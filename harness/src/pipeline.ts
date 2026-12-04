// Stages 3 to 9 for each batch (PIPELINE.md), run chapter by chapter.
import { Agents, StopRun } from "./agents.js";
import { materialize, mechanicalRaw, changeKey, type Candidate, type CheckReport, type RawVerse } from "./checks.js";
import { planBatches, type BatchPlan } from "./batching.js";
import { pretagVerse, c11, type PretaggedVerse, type Tables, type Locked } from "./pretag.js";
import { chapterVerses } from "./source.js";
import { newId, now, pool, seededShuffle, writeJson, readJson, type Limiter } from "./util.js";
import type { Glossary } from "./glossary.js";
import type { Reference } from "./reference.js";
import type { SourceVerse } from "./source.js";
import type { Store } from "./store.js";
import { existsSync } from "node:fs";
import { provisional, rawChange, type Disputed, type FinalReview } from "./hold.js";
import { readsAs, reword, type DriftAnswer } from "./drift.js";
import { applyAnswers, type Answer } from "./answer.js";
import { lowConfidence, normalizeTrigger, uncertainChanges, type Asked } from "./escalation.js";
import { keptDoubts, Questions, triageDoubts } from "./doubts.js";

export const TRANSLATORS = ["translator-minimalist", "translator-clarity", "translator-cadence"];
export const SCORER = "reviewer-scorer", AUDITOR = "reviewer-meaning-auditor";
const WEIGHTS = { S1: 0.4, S2: 0.3, S3: 0.2, S4: 0.1 };

export interface PipelineCtx {
  config: any; store: Store; agents: Agents; glossary: Glossary; reference: Reference;
  source: Map<string, SourceVerse>; tables: Tables; locked: Locked; log: (s: string) => void;
  /** The question list translator doubts go to; shared across runs when the config names one, else the run's own. */
  questions?: Questions;
  /** Chapter slots shared by several books run in one process; without it a book runs parallel_batches chapters at once. */
  slots?: Limiter;
}

export function acceptedMap(store: Store): Map<string, string> {
  const p = store.path("accepted.json");
  const m = new Map<string, string>();
  if (existsSync(p)) for (const [k, v] of Object.entries(readJson<Record<string, any>>(p))) m.set(k, v.text);
  return m;
}

function saveAccepted(store: Store, verses: Candidate["verses"], batchId: string, decisionId: string, status: "accepted" | "pending_human"): void {
  const p = store.path("accepted.json");
  const all: Record<string, any> = existsSync(p) ? readJson(p) : {};
  for (const v of verses) all[v.id] = { ...v, batch_id: batchId, decision_id: decisionId, status };
  writeJson(p, all);
}

// ---------- inputs ----------

function verseInput(v: PretaggedVerse) {
  return {
    id: v.id, kjv: v.text,
    italics: v.italics.map((s) => v.text.slice(s.start, s.end)),
    mechanical: v.mechanical.text,
    pretag: v.pretag.map((p) => ({ text: p.text, tag: p.tag, ...(p.number ? { number: p.number } : {}), ...(p.mandatory_update !== undefined ? { mandatory_update: p.mandatory_update } : {}), ...(p.glossary_id ? { glossary_id: p.glossary_id } : {}), ...(p.note ? { note: p.note } : {}) })),
  };
}

export function batchInput(ctx: PipelineCtx, plan: BatchPlan, prev: { batch_id: string; text: string }[], withRef: boolean) {
  const chapter = chapterVerses(ctx.source, plan.book, plan.chapter).map((v) => `${v.verse} ${v.text}`).join("\n");
  const glossary = ctx.glossary.relevant(plan.verses).map((g) => ({ id: g.id, kjv_form: g.kjv_form, forms: g.forms, sense: g.sense, update: g.update, category: g.category, ...(g.applies_when ? { applies_when: g.applies_when } : {}), ...(g.not_when ? { not_when: g.not_when } : {}), ...(g.verses?.length ? { verses: g.verses } : {}), status: g.status, examples: g.examples, exceptions: g.exceptions, notes: g.notes }));
  return {
    batch_id: plan.id, verses: plan.verses.map(verseInput),
    context: { chapter_text: chapter, previous_accepted: prev.slice(-2) },
    glossary_version: ctx.glossary.version, glossary,
    config: { plural_you_style: ctx.config.plural_you_style ?? "marker" },
    ...(withRef ? { reference: { original: Object.fromEntries(plan.verses.map((v) => [v.id, ctx.reference.originalCompact(v.id)])) } } : {}),
    ...judgeFeedback(ctx.store, plan.id),
  };
}

/** A blind judge found an error in this batch's accepted text: the retry sees what it found. */
function judgeFeedback(store: Store, batchId: string) {
  const r = store.all("judge_retries").filter((x) => x.batch_id === batchId).pop();
  return r ? { judge_feedback: { instruction: "A blind judge found these errors in the text accepted for this batch last time. Fix them unless the rules say otherwise.", findings: r.findings } } : {};
}

export function candidateView(c: Candidate, report: CheckReport, label: string) {
  return {
    label,
    verses: c.verses.map((v) => ({ id: v.id, text: v.text })),
    changes: c.verses.flatMap((v) => v.changes.map((ch) => ({ id: ch.id, verse_id: v.id, kjv: ch.kjv.text, update: ch.update.text, category: ch.category, reason: ch.reason, glossary_id: ch.glossary_id, auto: ch.auto, uncertain: ch.uncertain, evidence: ch.evidence }))),
    notes: c.notes,
    doubts: c.doubts ?? [],
    check_report: {
      passed: report.passed, metrics: report.metrics,
      gates_from_code: { G2: report.results.some((r) => r.check === "C3" && r.severity === "hard") ? "fail" : "pass", G3: report.results.some((r) => r.check === "C5" && r.severity === "hard") ? "fail" : "pass", G4: report.results.some((r) => r.check === "C2" && r.severity === "hard") ? "fail" : "pass", G5: report.results.some((r) => r.check === "C6" && r.severity === "hard") ? "fail" : "pass" },
      warnings: report.results.filter((r) => r.severity === "warning").map((r) => `${r.check} ${r.verse_id}: ${r.detail}`),
    },
  };
}

// ---------- reviews ----------

export interface Review { id: string; reviewer: string; round: number; labelToId: Record<string, string>; raw: any }

function weighted(scores: any): number | null {
  if (!scores) return null;
  const vals = Object.entries(WEIGHTS).map(([k, w]) => [scores[k], w] as [number, number]);
  if (vals.some(([s]) => typeof s !== "number")) return null;
  return +(vals.reduce((t, [s, w]) => t + s * w, 0) / 5).toFixed(3);
}

function reviewById(r: Review) {
  const byId: Record<string, any> = {};
  for (const c of r.raw.candidates ?? []) {
    const id = r.labelToId[c.label];
    if (id) byId[id] = { ...c, weighted: weighted(c.scores) };
  }
  const ranking = (r.raw.ranking ?? []).map((l: string) => r.labelToId[l]).filter(Boolean);
  return { byId, ranking };
}

/** The scorer's leading candidate: the highest weighted total among those it passed on every gate. */
function scorerLeader(s: Review): string | undefined {
  const S = reviewById(s);
  return Object.entries(S.byId).filter(([, c]: any) => Object.values(c.gates).every((g) => g === "pass") && c.weighted != null)
    .sort(([, x]: any, [, y]: any) => y.weighted - x.weighted)[0]?.[0];
}

const fails = (c: any, g: string) => c?.gates?.[g] === "fail";
const MEANING = ["G1", "G5"];

/**
 * The auditor has nothing to settle in a second round: it passed every gate on the scorer's leader, and the scorer
 * raised no meaning or glossary objection (G1, G5) to a candidate the auditor passed. The auditor's list is in no
 * particular order, so its first entry is not read as its choice.
 */
export function auditorClear(s: Review, a: Review): boolean {
  const S = reviewById(s), A = reviewById(a), lead = scorerLeader(s);
  if (!lead || !A.byId[lead] || !Object.values(A.byId[lead].gates).every((g) => g === "pass")) return false;
  return !Object.keys(A.byId).some((id) => MEANING.some((g) => fails(S.byId[id], g) && !fails(A.byId[id], g)));
}

/** The auditor lists the candidates it trusts in any order, so only the scorer's list is a ranking (A2-W2). */
const rankingOf = (r: Review, ranking: string[]) => (r.reviewer === AUDITOR ? [] : ranking);

function deanonymize(r: Review) {
  const { byId, ranking } = reviewById(r);
  return { review_id: r.id, reviewer: r.reviewer, round: r.round, candidates: byId, ranking: rankingOf(r, ranking), summary: r.raw.summary, round2_changes: r.raw.round2_changes };
}

type Pooled = { c: Candidate; r: CheckReport };
const textOf = (c: Candidate) => c.verses.map((v) => `${v.id}\t${v.text}`).join("\n");

/**
 * The review pool (A2-W1, A2-W4): each distinct text once, under the first candidate (by id) that wrote it, and the
 * mechanical draft only when it passed the checks and no translator wrote the same text. `same` lists, per
 * candidate kept, the candidates with identical text.
 */
export function dedupePool(checked: Pooled[], mech: Pooled): { pool: Pooled[]; same: Record<string, string[]> } {
  const byText = new Map<string, Pooled>(), same: Record<string, string[]> = {};
  const add = (x: Pooled) => {
    const rep = byText.get(textOf(x.c));
    if (rep) (same[rep.c.id] ??= []).push(x.c.id);
    else byText.set(textOf(x.c), x);
    return !rep;
  };
  checked.forEach(add);
  const pool = [...byText.values()];
  if (mech.r.passed && add(mech)) pool.push(mech);
  return { pool, same };
}

/**
 * Debate triggers (A2-W2): a gate split (G1, G2, G5) on a translator's candidate, or the scorer's two best different
 * texts within the score gap. A split on the mechanical draft does not count: it is never the only choice.
 */
export function debateReasons(s: Review, a: Review, mechId: string, gap: number): string[] {
  const S = reviewById(s), A = reviewById(a), out: string[] = [];
  for (const id of Object.keys(S.byId)) if (id !== mechId && A.byId[id])
    for (const g of ["G1", "G2", "G5"]) if (S.byId[id].gates?.[g] !== A.byId[id].gates?.[g]) out.push(`gate_${g}_${id}`);
  const passed = Object.values(S.byId).filter((c: any) => Object.values(c.gates ?? {}).every((g) => g === "pass") && c.weighted != null)
    .map((c: any) => c.weighted as number).sort((x, y) => y - x);
  if (passed.length >= 2 && passed[0]! - passed[1]! < gap) out.push("close_scores");
  return out;
}

/**
 * Who may win (A2-C3, A1-11, A2-W3). Both reviewers must have judged the candidate in their final round. G2 from
 * either reviewer disqualifies; G1 (meaning) and G5 (glossary sense) disqualify only from the meaning auditor. The
 * scorer's G1 and G5 fails trigger the debate, where the auditor answers them, but do not veto on their own.
 */
export function eligibleIds(ids: string[], finals: { reviewer: string; candidates: Record<string, any> }[]): { eligible: string[]; unjudged: string[] } {
  const unjudged = ids.filter((id) => finals.some((r) => !r.candidates[id]?.gates));
  const vetoes = (r: { reviewer: string }, c: any) => fails(c, "G2") || (r.reviewer === AUDITOR && MEANING.some((g) => fails(c, g)));
  const eligible = ids.filter((id) => !unjudged.includes(id) && !finals.some((r) => vetoes(r, r.candidates[id])));
  return { eligible, unjudged };
}

/** Re-express another reviewer's review in this reviewer's labels. */
/** Debate: each reviewer reconsiders against the other reviewer's first round, never its own. */
export const otherReview = (reviewer: string, scorer: Review, auditor: Review): Review => (reviewer === SCORER ? auditor : scorer);

/** A review in another reviewer's labels: the same candidates, as that reviewer knows them. */
export function relabel(other: Review, idToLabel: Record<string, string>) {
  const { byId, ranking } = reviewById(other);
  return {
    candidates: Object.entries(byId).map(([id, c]) => ({ ...c, label: idToLabel[id] })).filter((c) => c.label),
    ranking: rankingOf(other, ranking).map((id: string) => idToLabel[id]).filter(Boolean), summary: other.raw.summary,
  };
}

// ---------- batch ----------

export async function processBatch(ctx: PipelineCtx, plan: BatchPlan, prev: { batch_id: string; text: string }[]): Promise<{ status: string; text: string }> {
  const { store, agents, config } = ctx;
  const b = plan.id;
  const passages = plan.verses.map((v) => v.id).join(", ");
  store.add("batches", { id: b, book: plan.book, chapter: plan.chapter, verse_ids: plan.verses.map((v) => v.id), glossary_version: ctx.glossary.version, warnings: plan.verses.flatMap((v) => v.warnings.concat(c11(v, ctx.reference.secondPersonCounts(v.id)) ?? [])), at: now() });

  // Stage 3: translate
  store.setBatch(b, "translating");
  const cands: { c: Candidate; r: CheckReport }[] = [];
  await Promise.all(TRANSLATORS.map(async (t) => {
    const input = batchInput(ctx, plan, prev, agents.hasReference(t));
    let raw: any;
    try { raw = await agents.run(t, input, { batch_id: b, purpose: "translate" }); }
    catch (e: any) { if (e instanceof StopRun) throw e; ctx.log(`  ${b} ${t} failed: ${e.message}`); return; }
    let m = materialize(raw, { id: `${b}.${t.replace("translator-", "")}`, batch_id: b, author: t, attempt: 1 }, plan.verses, ctx.tables, ctx.glossary);
    // Stage 4: check, one repair
    if (!m.report.passed && (config.repair_attempts ?? 1) > 0) {
      store.add("candidates", m.candidate); store.add("check_reports", m.report);
      const failures = m.report.results.filter((r) => r.severity === "hard").map((r) => `${r.check} ${r.verse_id ?? ""}: ${r.detail}`);
      try {
        const raw2 = await agents.run(t, { ...input, repair: { previous_output: raw, failed_checks: failures, instruction: "Your candidate failed these code checks. Fix them and return the full output again." } }, { batch_id: b, purpose: "repair" });
        m = materialize(raw2, { id: `${b}.${t.replace("translator-", "")}`, batch_id: b, author: t, attempt: 2 }, plan.verses, ctx.tables, ctx.glossary);
      } catch (e: any) { if (e instanceof StopRun) throw e; ctx.log(`  ${b} ${t} repair failed: ${e.message}`); }
    }
    m.candidate.eligible = m.report.passed;
    store.add("candidates", m.candidate); store.add("check_reports", m.report);
    cands.push({ c: m.candidate, r: m.report });
  }));
  const mechM = materialize(mechanicalRaw(plan.verses), { id: `${b}.mechanical`, batch_id: b, author: "mechanical", attempt: 1 }, plan.verses, ctx.tables, ctx.glossary);
  mechM.candidate.eligible = mechM.report.passed;
  store.add("candidates", mechM.candidate); store.add("check_reports", mechM.report);
  const mech = { c: mechM.candidate, r: mechM.report };
  const checked = cands.filter((x) => x.r.passed).sort((x, y) => x.c.id.localeCompare(y.c.id));
  const { pool: pool_, same } = dedupePool(checked, mech);
  const shown = pool_.filter((x) => x !== mech).map((x) => x.c.id);
  if (Object.keys(same).length) ctx.log(`  ${b} identical texts reviewed once: ${Object.entries(same).map(([k, v]) => `${k} = ${v.join(", ")}`).join("; ")}`);

  // Stage 5: review round 1 (anonymized per reviewer)
  store.setBatch(b, "reviewing");
  const labelsFor = (reviewer: string) => {
    const shuffled = seededShuffle(shown, `${b}:${reviewer}`);
    const labelToId: Record<string, string> = pool_.includes(mech) ? { M: mech.c.id } : {};
    shuffled.forEach((id, i) => { labelToId[String.fromCharCode(65 + i)] = id; });
    const idToLabel = Object.fromEntries(Object.entries(labelToId).map(([l, id]) => [id, l]));
    return { labelToId, idToLabel };
  };
  const reviewers = [SCORER, AUDITOR];
  const maps = Object.fromEntries(reviewers.map((r) => [r, labelsFor(r)]));
  const reviewInput = (reviewer: string, round: number, other?: Review) => {
    const { idToLabel } = maps[reviewer];
    const views = pool_.map((x) => candidateView(x.c, x.r, idToLabel[x.c.id])).sort((a, b2) => a.label.localeCompare(b2.label));
    const base = batchInput(ctx, plan, prev, agents.hasReference(reviewer));
    return { ...base, round, candidates: views, ...(other ? { other_review: relabel(other, idToLabel) } : {}) };
  };
  const runReview = async (reviewer: string, round: number, other?: Review): Promise<Review> => {
    const raw = await agents.run(reviewer, reviewInput(reviewer, round, other), { batch_id: b, purpose: `review_r${round}` });
    const r: Review = { id: newId(`rev-${round}`), reviewer, round, labelToId: maps[reviewer].labelToId, raw };
    store.add("reviews", { id: r.id, batch_id: b, reviewer, round, label_map: r.labelToId, ...raw });
    return r;
  };
  let [rs, ra] = await Promise.all([runReview(SCORER, 1), runReview(AUDITOR, 1)]);

  // Stage 6: debate, if triggered
  const reasons = debateReasons(rs, ra, mech.c.id, config.escalation?.score_gap ?? 0.05);
  let debated = false;
  if (reasons.length && (config.debate_rounds ?? 1) > 0) {
    store.setBatch(b, "debating");
    // The auditor is the costly reviewer. When it already passed every gate on the leading candidates, only the
    // scorer reconsiders, against the auditor's first-round review; the auditor's first round stands as final.
    const rest = config.debate_skip_clear_auditor !== false && auditorClear(rs, ra);
    if (rest) ctx.log(`  ${b} auditor clear on the leaders; scorer alone reconsiders`);
    const [rs2, ra2] = await Promise.all([runReview(SCORER, 2, otherReview(SCORER, rs, ra)), rest ? Promise.resolve(ra) : runReview(AUDITOR, 2, otherReview(AUDITOR, rs, ra))]);
    rs = rs2; ra = ra2; debated = true;
  }
  const finalReviews = [rs, ra].map(deanonymize);

  // Eligibility: checks passed, judged by both reviewers, and no veto in their final round.
  const { eligible, unjudged } = eligibleIds(pool_.map((x) => x.c.id), finalReviews);
  if (unjudged.length) ctx.log(`  ${b} not judged by both reviewers, so not eligible: ${unjudged.join(", ")}`);
  const authorOf = new Map([...cands, mech].map((x) => [x.c.id, x.c.author]));

  // Stage 7: coordinate
  store.setBatch(b, "coordinating");
  const minConfidence = config.escalation?.min_confidence ?? 0.7;
  const coordIn = {
    ...batchInput(ctx, plan, prev, agents.hasReference("coordinator")),
    candidates: pool_.map((x) => ({ id: x.c.id, author: x.c.author, same_text_as: (same[x.c.id] ?? []).map((id) => authorOf.get(id)), ...candidateView(x.c, x.r, x.c.id),
      glossary_proposals: [x.c, ...(same[x.c.id] ?? []).map((id) => cands.find((y) => y.c.id === id)?.c)].flatMap((c) => c?.glossary_proposals ?? []) })),
    reviews: finalReviews, eligible, ...(unjudged.length ? { unjudged } : {}), debate: { ran: debated, triggers: reasons }, confidence_threshold: minConfidence,
    ...(eligible.length === 0 ? { note: "No candidate is eligible. Escalate, with a precise question and your recommendation." } : {}),
  };
  const raw = await agents.run("coordinator", coordIn, { batch_id: b, purpose: "coordinate" });
  const decisionId = newId("D");
  let outcome = raw.outcome as string;
  let escalation = raw.escalation ?? null;
  let finalVerses: Candidate["verses"] | null = null;
  const escalate = (trigger: string, question: string, asked?: Partial<Asked>) => {
    outcome = "escalate";
    escalation = { ...asked, trigger, question, options: escalation?.options ?? pool_.map((x) => ({ label: x.c.author, ref: x.c.id })), recommendation: escalation?.recommendation ?? raw.winner ?? null, coordinator_outcome: raw.outcome };
  };
  const byId = new Map(pool_.map((x) => [x.c.id, x]));

  if (outcome === "select") {
    const w = byId.get(raw.winner);
    if (!w || !eligible.includes(raw.winner)) escalate("invalid_selection", `Coordinator selected ${raw.winner}, which is not eligible.`);
    else finalVerses = w.c.verses;
  } else if (outcome === "merge") {
    const m = materialize({ verses: raw.final_verses ?? [] }, { id: `${b}.merge`, batch_id: b, author: "coordinator", attempt: 1 }, plan.verses, ctx.tables, ctx.glossary);
    store.add("candidates", m.candidate); store.add("check_reports", m.report);
    const known = new Set<string>();
    for (const id of eligible) for (const v of byId.get(id)!.c.verses) for (const ch of v.changes) known.add(changeKey(ch.kjv.text, ch.update.text));
    for (const r of [rs, ra]) for (const c of r.raw.candidates ?? []) for (const cc of c.change_comments ?? []) if (cc.verdict === "alternative" && cc.alternative_text) {
      const cand = byId.get(r.labelToId[c.label]); const ch = cand?.c.verses.flatMap((v) => v.changes).find((x) => x.id === cc.change_id);
      if (ch) known.add(changeKey(ch.kjv.text, cc.alternative_text));
    }
    const novel = m.candidate.verses.flatMap((v) => v.changes).filter((ch) => !ch.auto && !known.has(changeKey(ch.kjv.text, ch.update.text)));
    if (!m.report.passed) escalate("merge_failed_checks", `Merged text failed checks: ${m.report.results.filter((r) => r.severity === "hard").map((r) => r.detail).join("; ").slice(0, 400)}`);
    else if (novel.length) escalate("merge_new_wording", `Merge introduced wording not in any eligible candidate or reviewer alternative: ${novel.map((c) => `"${c.kjv.text}" -> "${c.update.text}"`).join(", ")}`);
    else finalVerses = m.candidate.verses;
  }
  if (outcome !== "escalate" && finalVerses) {
    const late = acceptedEscalation(raw, minConfidence, finalVerses);
    if (late) escalate(late.trigger, late.asked.question, late.asked);
  }
  if (outcome === "escalate") escalation = { ...(escalation ?? {}), trigger: normalizeTrigger(escalation?.trigger, eligible.length) };

  const decision = {
    id: decisionId, batch_id: b, decided_by: "coordinator", outcome, winner: outcome === "select" ? raw.winner : null,
    coordinator_raw_outcome: raw.outcome, final_verses: finalVerses, rationale: raw.rationale, cites: raw.cites ?? [],
    confidence: raw.confidence, glossary_version: ctx.glossary.version, glossary_proposals: raw.glossary_proposals ?? [],
    escalation: outcome === "escalate" ? escalation : null, eligible, same_text: same, debate: { ran: debated, triggers: reasons }, at: now(),
  };
  store.add("decisions", decision);

  // Stage 8-9: glossary and accept
  if (outcome === "escalate") {
    const rec = byId.get(escalation?.recommendation) ?? byId.get(raw.winner) ?? byId.get(eligible[0]) ?? mech;
    // Until a human decides, the batch keeps its undisputed edits and holds only the disputed words.
    const { prov, fields } = holdBatch(ctx, { batchId: b, decisionId, verses: plan.verses, pool: pool_, reviews: finalReviews, esc: escalation ?? {}, recommendation: escalation?.recommendation ?? raw.winner });
    store.add("escalations", { id: newId("E"), batch_id: b, decision_id: decisionId, passages, ...escalation, recommended_candidate: rec.c.id, ...fields, status: "open", at: now() });
    store.setBatch(b, "escalated");
    ctx.log(`  ${b} ESCALATED (${escalation?.trigger}); ${prov.held.length} change(s) held`);
    return { status: "escalated", text: prov.candidate.verses.map((v) => v.text).join(" ") };
  }
  applyAccepted(ctx, b, decisionId, finalVerses!, raw.glossary_proposals ?? []);
  noteDoubts(ctx, b, decisionId, finalVerses!, cands.map((x) => x.c), outcome === "select" ? [raw.winner, ...(same[raw.winner] ?? [])] : eligible, finalReviews);
  ctx.log(`  ${b} accepted (${outcome}${outcome === "select" ? " " + raw.winner : ""}${debated ? ", debated" : ""})`);
  return { status: "accepted", text: finalVerses!.map((v) => v.text).join(" ") };
}

function applyAccepted(ctx: PipelineCtx, batchId: string, decisionId: string, verses: Candidate["verses"], proposals: any[]): void {
  const used = verses.flatMap((v) => v.changes.map((c) => c.glossary_id).filter(Boolean)) as string[];
  ctx.glossary.recordUses([...used, ...keptSenses(storedVerses(ctx, batchId), verses, ctx.glossary)]);
  const { added, conflicts, refused } = ctx.glossary.propose(proposals, decisionId);
  for (const c of conflicts) ctx.store.add("escalations", { id: newId("E"), batch_id: batchId, decision_id: decisionId, trigger: "glossary_conflict", question: `Glossary conflict for "${c.kjv_form}" (${c.sense}): existing "${c.existing}" (${c.existing_id}) vs proposed "${c.proposed}".`, options: [{ label: c.existing, ref: c.existing_id }, { label: c.proposed, ref: "proposed" }], conflict: c, status: "open", blocking: false, at: now() });
  if (added.length) ctx.store.add("events", { id: newId("ev"), type: "glossary_added", batch_id: batchId, decision_id: decisionId, entries: added, at: now() });
  if (refused.length) ctx.store.add("events", { id: newId("ev"), type: "glossary_refused", batch_id: batchId, decision_id: decisionId, reason: "no applies_when", proposals: refused, at: now() });
  saveAccepted(ctx.store, verses, batchId, decisionId, "accepted");
  ctx.store.setBatch(batchId, "accepted");
}

// ---------- run ----------

/** Every chapter queued for a shared slot; once one chapter stops the book, its chapters still waiting are skipped. */
async function slotted(slots: Limiter, chapters: number[], run: (ch: number) => Promise<void>): Promise<void> {
  let stop: unknown = null;
  const one = async (ch: number) => {
    if (stop) return;
    try { await run(ch); } catch (e) { stop ??= e; }
  };
  await Promise.all(chapters.map((ch) => slots(() => one(ch))));
  if (stop) throw stop;
}

export async function runBook(ctx: PipelineCtx, book: string, chapters: number[]): Promise<void> {
  const { config, store } = ctx;
  // Batches that fail one after another mean the provider is down or refusing calls, not that the batches are bad:
  // stop the run and leave them to be retried on resume, rather than fail everything that follows.
  const maxFailures = config.max_consecutive_failures ?? 3;
  let failures = 0;
  const runChapter = async (ch: number) => {
    const verses = chapterVerses(ctx.source, book, ch).map((v) => pretagVerse(v, ctx.tables, ctx.locked, ctx.glossary));
    const plans = planBatches(verses, config.batch?.min_verses ?? 2, config.batch?.max_verses ?? 6);
    const prev: { batch_id: string; text: string }[] = [];
    const accepted = acceptedMap(store);
    for (const plan of plans) {
      const st = store.batchState(plan.id);
      if (st === "accepted" || st === "escalated") {
        prev.push({ batch_id: plan.id, text: plan.verses.map((v) => accepted.get(v.id) ?? v.text).join(" ") });
        continue;
      }
      // Re-pretag with the current glossary, since earlier batches may have added entries.
      const fresh = { ...plan, verses: plan.verses.map((v) => pretagVerse(ctx.source.get(v.id)!, ctx.tables, ctx.locked, ctx.glossary)) };
      ctx.log(`${plan.id} (${fresh.verses[0].verse}-${fresh.verses[fresh.verses.length - 1].verse})`);
      try {
        const r = await processBatch(ctx, fresh, prev);
        prev.push({ batch_id: plan.id, text: r.text });
        failures = 0;
      } catch (e: any) {
        store.setBatch(plan.id, "failed", String(e.message ?? e));
        if (e instanceof StopRun) throw e;
        ctx.log(`  ${plan.id} FAILED: ${e.message}`);
        if (++failures >= maxFailures) throw new StopRun(`${failures} batches failed in a row, last: ${e.message}`);
        prev.push({ batch_id: plan.id, text: plan.verses.map((v) => v.mechanical.text).join(" ") });
      }
    }
  };
  if (ctx.slots) return slotted(ctx.slots, chapters, runChapter);
  await pool(chapters, config.parallel_batches ?? 1, runChapter);
}

// ---------- provisional text for an existing run ----------

interface HoldArgs {
  batchId: string; decisionId: string; verses: PretaggedVerse[]; pool: { c: Candidate; r: CheckReport }[];
  reviews: FinalReview[]; esc: { disputed?: Disputed[]; focus_verses?: string[]; question?: string }; recommendation?: string | null;
}
/**
 * Why an accepted text still goes to a person, in order: the coordinator was not confident, or a change is marked
 * uncertain. Null when it can stand. A translator's doubt on a kept word does not hold the batch (noteDoubts).
 */
export function acceptedEscalation(raw: { confidence?: number; doubts?: unknown[] }, minConfidence: number, verses: Candidate["verses"]): { trigger: string; asked: Asked } | null {
  if ((raw.confidence ?? 0) < minConfidence) return { trigger: "low_confidence", asked: lowConfidence(raw.confidence, minConfidence, raw.doubts) };
  const unsure = verses.flatMap((v) => v.changes).filter((c) => c.uncertain);
  return unsure.length ? { trigger: "uncertain_sense", asked: uncertainChanges(unsure) } : null;
}

/**
 * A reviewer's notes that raise a concern: the gate notes of a candidate that failed a gate, and the comments that
 * disagree or offer an alternative. A note on a passing candidate often answers the doubt by keeping the word.
 */
export function concernNotes(c: any): string[] {
  const failed = Object.values(c.gates ?? {}).includes("fail");
  const objections = (c.change_comments ?? []).filter((x: any) => x.verdict && x.verdict !== "agree");
  return [...(failed ? c.gate_notes ?? [] : []), ...objections.map((x: any) => `${x.reason ?? ""} ${x.alternative_text ?? ""}`)];
}

/**
 * The winning translators' doubts on words the accepted text keeps go to the question list. A doubt that opens a
 * question is a non-blocking escalation on the batch; the rest are recorded as notes.
 */
function noteDoubts(ctx: PipelineCtx, batchId: string, decisionId: string, verses: Candidate["verses"], cands: Candidate[], winners: string[], reviews: { candidates: Record<string, any>; summary?: string }[]): void {
  const doubts = keptDoubts(cands.filter((c) => winners.includes(c.id)).flatMap((c) => c.doubts ?? []), verses);
  if (!doubts.length) return;
  const reviewNotes = reviews.flatMap((r) => Object.values(r.candidates).flatMap(concernNotes));
  ctx.questions ??= new Questions(ctx.store.path("questions.json"));
  const out = triageDoubts(doubts, { others: cands.filter((c) => !winners.includes(c.id)), reviewNotes }, ctx.glossary, ctx.questions, { run: ctx.store.state.run_id, batch_id: batchId });
  for (const t of out) {
    ctx.store.add("doubts", { batch_id: batchId, decision_id: decisionId, ...t, at: now() });
    if (t.verdict === "opened") ctx.store.add("escalations", { id: newId("E"), batch_id: batchId, decision_id: decisionId, trigger: "doubt_question", question_id: t.question_id, question: `${t.doubt.verse_id} "${t.doubt.kjv}" was kept, but a translator doubted it: ${t.doubt.question || "should it change?"} (${t.backing.join("; ") || "noted three times"})`, disputed: [{ verse_id: t.doubt.verse_id, kjv: t.doubt.kjv }], focus_verses: [t.doubt.verse_id], status: "open", blocking: false, at: now() });
  }
  ctx.log(`  ${batchId} doubts: ${out.map((t) => `"${t.doubt.kjv}" ${t.verdict}`).join(", ")}`);
}

/** Build, check and record an escalated batch's provisional text, and save it pending a human. Returns the escalation's new fields. */
function holdBatch(ctx: PipelineCtx, a: HoldArgs) {
  const prov = provisional({
    batchId: a.batchId, verses: a.verses, pool: a.pool, reviews: a.reviews, recommendation: a.recommendation,
    disputed: a.esc.disputed, focus: a.esc.focus_verses, question: a.esc.question, tables: ctx.tables, glossary: ctx.glossary,
  });
  prov.candidate.eligible = prov.report.passed;
  ctx.store.add("candidates", prov.candidate); ctx.store.add("check_reports", prov.report);
  saveAccepted(ctx.store, prov.candidate.verses, a.batchId, a.decisionId, "pending_human");
  return { prov, fields: { provisional_candidate: prov.candidate.id, provisional_base: prov.base, held: prov.held } };
}

const latest = <T extends { id: string }>(xs: T[]) => [...new Map(xs.map((x) => [x.id, x])).values()];
/** A batch's translator candidates from the record, with their check reports. */
function storedPool(store: Store, b: string): { c: Candidate; r: CheckReport }[] {
  const reports = new Map(store.all("check_reports").map((r) => [r.candidate_id, r]));
  const own = latest(store.all("candidates")).filter((c) => c.batch_id === b && !["coordinator", "provisional"].includes(c.author));
  return own.filter((c) => reports.has(c.id)).map((c) => ({ c, r: reports.get(c.id)! }));
}
/** Each reviewer's last review of a batch, deanonymized. */
function storedReviews(store: Store, b: string): FinalReview[] {
  const last = new Map<string, any>();
  for (const r of store.all("reviews").filter((r) => r.batch_id === b)) last.set(r.reviewer, r);
  return [...last.values()].map((r) => deanonymize({ id: r.id, reviewer: r.reviewer, round: r.round, labelToId: r.label_map, raw: r }));
}
/** A batch's verses, pretagged again from the source. */
function storedVerses(ctx: PipelineCtx, b: string): PretaggedVerse[] {
  const ids: string[] = ctx.store.all("batches").filter((x) => x.id === b).pop()?.verse_ids ?? [];
  return ids.map((id) => pretagVerse(ctx.source.get(id)!, ctx.tables, ctx.locked, ctx.glossary));
}

/** Rebuild the provisional text of every open escalation from the record, with no model calls. */
export function holdOpenEscalations(ctx: PipelineCtx): { batch: string; held: number; base: string | null }[] {
  const open = latest(ctx.store.all("escalations")).filter((e) => e.status === "open" && e.trigger !== "glossary_conflict");
  return open.map((esc) => {
    const b = esc.batch_id;
    const { prov, fields } = holdBatch(ctx, {
      batchId: b, decisionId: esc.decision_id, verses: storedVerses(ctx, b), pool: storedPool(ctx.store, b),
      reviews: storedReviews(ctx.store, b), esc, recommendation: esc.recommendation ?? esc.recommended_candidate,
    });
    ctx.store.add("escalations", { ...esc, ...fields, at: now() });
    return { batch: b, held: prov.held.length, base: prov.base };
  });
}

// ---------- human resolution ----------

/** The open escalation on a batch, the one a human resolves. */
export function openEscalation(store: Store, batch: string): any {
  const esc = latest(store.all("escalations")).filter((e) => e.batch_id === batch && e.status === "open" && e.trigger !== "glossary_conflict").pop();
  if (!esc) throw new Error(`no open escalation for ${batch}`);
  return esc;
}

/** A human's answers written into an escalation's provisional text and checked. Throws if a span is gone or a check fails. */
export function answeredCandidate(ctx: PipelineCtx, esc: any, answers: Answer[], by: string): Candidate {
  const prov = latest(ctx.store.all("candidates")).find((c) => c.id === esc.provisional_candidate);
  if (!prov) throw new Error(`${esc.batch_id} has no provisional text: run "hold" first`);
  return checkedAnswers(ctx, esc.batch_id, prov.verses, answers, by);
}

/** Answers written into a batch's text (provisional or accepted), checked and recorded as the human's candidate. */
function checkedAnswers(ctx: PipelineCtx, b: string, base: Candidate["verses"], answers: Answer[], by: string): Candidate {
  const verses = storedVerses(ctx, b);
  const kjv = new Map(verses.map((v) => [v.id, ctx.source.get(v.id)!.text]));
  const a = applyAnswers(base, kjv, answers, by);
  if (a.errors.length) throw new Error(a.errors.join("; "));
  return checkedVerses(ctx, b, verses, a.verses);
}

/** A person's text for a batch, checked and recorded as the human's candidate; a hard failure refuses it. */
function checkedVerses(ctx: PipelineCtx, b: string, verses: PretaggedVerse[], raw: RawVerse[]): Candidate {
  const m = materialize({ verses: raw }, { id: `${b}.human`, batch_id: b, author: "human", attempt: 1 }, verses, ctx.tables, ctx.glossary);
  const hard = m.report.results.filter((r) => r.severity === "hard" && !r.passed);
  if (hard.length) throw new Error(hard.map((r) => `${r.verse_id ?? b} ${r.check}: ${r.detail}`).join("; "));
  m.candidate.eligible = true;
  ctx.store.add("candidates", m.candidate); ctx.store.add("check_reports", m.report);
  return m.candidate;
}

/**
 * An escalation as a save will record it: marked when the person confirmed it in bulk ("Confirm all" in the viewer)
 * rather than ruling it alone, so it isn't shown to helpers as a ruling. An earlier mark never carries over.
 */
export function marked(esc: any, bulk: boolean): any {
  const { bulk: _old, ...rest } = esc;
  return bulk ? { ...rest, bulk: true } : rest;
}

/** Record a human's resolution of an escalation and accept the chosen text. */
export function acceptResolution(ctx: PipelineCtx, esc: any, cand: Candidate, by: string, note?: string, answers?: Answer[]): void {
  const decisionId = newId("D");
  ctx.store.add("decisions", { id: decisionId, batch_id: esc.batch_id, decided_by: by, outcome: "select", winner: cand.id, final_verses: cand.verses, rationale: note ?? `Human resolution of escalation ${esc.id}.`, confidence: 1, supersedes: esc.decision_id, at: now() });
  ctx.store.add("escalations", { ...esc, status: "resolved", resolved_by: by, resolution: cand.id, ...(answers ? { answers } : {}), resolved_at: now() });
  // The answers become ratified rulings, so the next run follows them instead of asking again.
  const ruled = answers?.length ? ctx.glossary.rule(answers, by, decisionId) : [];
  if (ruled.length) ctx.store.add("events", { id: newId("ev"), type: "glossary_ruled", batch_id: esc.batch_id, decision_id: decisionId, entries: ruled, by, at: now() });
  applyAccepted(ctx, esc.batch_id, decisionId, cand.verses, []);
}

/**
 * A person's answer to a doubted word's question, one wording per verse (null keeps it). A form answered the same
 * way in every verse is ruled edition-wide, so it is not asked about again; a form answered differently by verse
 * (another sense) is ruled per verse. A KEEP resolves the escalation as it is; a change is written into the
 * batch's accepted text and checked like any human answer.
 */
export function answerQuestion(ctx: PipelineCtx, questionId: string, answers: Answer[], by: string, bulk = false): { batches: string[]; ruled: string[] } {
  const open = latest(ctx.store.all("escalations")).filter((e) => e.trigger === "doubt_question" && e.question_id === questionId && e.status === "open");
  if (!open.length) throw new Error(`no open escalation for question ${questionId}`);
  const answerOf = (d: Disputed) => answers.find((a) => a.verse_id === d.verse_id && a.kjv.toLowerCase() === d.kjv.toLowerCase());
  const missing = open.flatMap((e) => e.disputed as Disputed[]).filter((d) => !answerOf(d));
  if (missing.length) throw new Error(`no answer for ${missing.map((d) => `${d.verse_id} "${d.kjv}"`).join(", ")}`);
  const ruled = ruleWord(ctx, answers, by, questionId);
  const accepted: Record<string, any> = readJson(ctx.store.path("accepted.json"));
  for (const found of open) {
    const esc = marked(found, bulk), mine: Answer[] = esc.disputed.map((d: Disputed) => answerOf(d)!);
    if (mine.every((a) => a.wording === null)) {
      ctx.store.add("escalations", { ...esc, status: "resolved", resolved_by: by, resolution: "KEEP", answers: mine, resolved_at: now() });
      continue;
    }
    const base = latest(ctx.store.all("batches")).find((x) => x.id === esc.batch_id)!.verse_ids.map((id: string) => accepted[id]);
    acceptResolution(ctx, esc, checkedAnswers(ctx, esc.batch_id, base, mine, by), by, `Answer to ${questionId}.`, mine);
  }
  ctx.questions?.answer(questionId, answers, by);
  return { batches: [...new Set(open.map((e) => e.batch_id as string))], ruled };
}

/** The latest consistency record for a drift group. */
function driftRecord(ctx: PipelineCtx, groupId: string): any {
  const rec = ctx.store.all("consistency").filter((r) => r.group?.id === groupId).pop();
  if (!rec) throw new Error(`no consistency group ${groupId}`);
  return rec;
}

/** One batch's verses with the drift answers written in, or the reasons they cannot be. */
function reworded(ctx: PipelineCtx, ids: string[], accepted: Record<string, any>, form: string, answers: DriftAnswer[], by: string): { raw: RawVerse[]; errors: string[] } {
  const errors: string[] = [];
  const raw = ids.map((id) => {
    const v = accepted[id], a = answers.find((x) => x.verse_id === id), kjv = ctx.source.get(id)!.text;
    if (!a || readsAs(kjv, v, form, a.wording)) return { id, text: v.text, changes: v.changes.filter((c: any) => !c.auto).map(rawChange) };
    const r = reword(kjv, v, form, a.wording, by);
    if (typeof r === "string") { errors.push(r); return { id, text: v.text, changes: [] }; }
    return r;
  });
  return { raw, errors };
}

/**
 * A person's ruling on a drift group: how the form reads in each verse shown. Verses that already read so are left
 * alone; the rest are rewritten, checked and accepted batch by batch, all or none. Returns the batches changed.
 */
export function ruleDrift(ctx: PipelineCtx, groupId: string, answers: DriftAnswer[], by: string): string[] {
  const rec = driftRecord(ctx, groupId), form = rec.group.kjv_form as string;
  const shown = new Set<string>(rec.group.verses.map((v: any) => v.verse_id));
  const stray = answers.filter((a) => !shown.has(a.verse_id)).map((a) => a.verse_id);
  if (stray.length) throw new Error(`not in ${groupId}: ${stray.join(", ")}`);
  const accepted: Record<string, any> = readJson(ctx.store.path("accepted.json"));
  const batches = latest(ctx.store.all("batches"));
  const touched = [...new Set(answers.filter((a) => !readsAs(ctx.source.get(a.verse_id)!.text, accepted[a.verse_id], form, a.wording)).map((a) => accepted[a.verse_id].batch_id as string))];
  const planned = touched.map((b) => {
    const ids: string[] = batches.find((x) => x.id === b)!.verse_ids;
    const r = reworded(ctx, ids, accepted, form, answers, by);
    if (r.errors.length) throw new Error(r.errors.join("; "));
    return { b, cand: checkedVerses(ctx, b, storedVerses(ctx, b), r.raw) };
  });
  for (const { b, cand } of planned) {
    const decisionId = newId("D");
    ctx.store.add("decisions", { id: decisionId, batch_id: b, decided_by: by, outcome: "select", winner: cand.id, final_verses: cand.verses, rationale: `Consistency ruling on ${groupId}.`, confidence: 1, supersedes: accepted[cand.verses[0]!.id]?.decision_id ?? null, at: now() });
    applyAccepted(ctx, b, decisionId, cand.verses, []);
  }
  ctx.store.add("consistency", { ...rec, status: "ruled", ruling: answers, ruled_by: by, at: now() });
  return touched;
}

/** Glossary rulings for a word's answers: edition-wide for a form answered alike everywhere, per verse otherwise. */
function ruleWord(ctx: PipelineCtx, answers: Answer[], by: string, questionId: string): string[] {
  const byForm = new Map<string, Answer[]>();
  for (const a of answers) byForm.set(a.kjv.toLowerCase(), [...(byForm.get(a.kjv.toLowerCase()) ?? []), a]);
  const uniform = [...byForm.values()].filter((as) => new Set(as.map((a) => a.wording)).size === 1);
  const mixed = [...byForm.values()].filter((as) => !uniform.includes(as)).flat();
  return [...ctx.glossary.rule(uniform.map((as) => as[0]!), by, questionId, true), ...ctx.glossary.rule(mixed, by, questionId)];
}

/** Open glossary_conflict escalations. */
export const openConflicts = (store: Store): any[] =>
  latest(store.all("escalations")).filter((e) => e.trigger === "glossary_conflict" && e.status === "open");

/** A human settles a glossary conflict: the existing entry is ratified, or replaced by the proposed rendering. */
export function settleConflict(ctx: PipelineCtx, esc: any, pick: "existing" | "proposed", by: string): string {
  const c = esc.conflict ?? { existing_id: esc.options?.[0]?.ref, proposed: esc.options?.[1]?.label, decision_id: esc.decision_id };
  const id = ctx.glossary.settle(c, pick, by);
  ctx.store.add("escalations", { ...esc, status: "resolved", resolved_by: by, resolution: id, resolved_at: now() });
  return id;
}

/**
 * KEEP senses a batch applied: a kept word makes no change to cite, so without this a KEEP entry never gains a
 * use. A tagged word left unchanged, whose form has a KEEP entry, counts as a use of that entry.
 */
export function keptSenses(pretagged: PretaggedVerse[], verses: Candidate["verses"], glossary: Glossary): string[] {
  const out: string[] = [];
  for (const pv of pretagged) {
    const changes = verses.find((v) => v.id === pv.id)?.changes ?? [];
    for (const p of pv.pretag) {
      const e = p.tag === "glossary" && p.glossary_id ? glossary.get(p.glossary_id) : undefined;
      if (e?.update === "KEEP" && !changes.some((c) => c.kjv.start < p.end && p.start < c.kjv.end)) out.push(e.id);
    }
  }
  return out;
}
