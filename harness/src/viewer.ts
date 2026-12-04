// Viewer data builder. Computes every displayed run of text here, in code, and verifies it against the
// source before the data is written. The web app in ../viewer only renders these runs; it never computes a diff.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { align, hunks, tokenize } from "./text.js";
import { readJson, readJsonl } from "./util.js";
import { reference as ref, USFM_NAME } from "./books.js";
import type { Store } from "./store.js";
import type { SourceVerse } from "./source.js";
import { choicesFor, chosenIndex, split, type Comment, type Drafted } from "./answer.js";
import { touches, type Disputed } from "./hold.js";
import { ruleBook } from "./rules.js";
import { driftItem, glossaryItems, glossaryJudgePath, pileOf, withGlossaryAnswers, type PreAnswer } from "./answering.js";
import { placeIn } from "./drift.js";
import { bookOfRun, manifestClash } from "./runscope.js";

interface Layer { start: number; end: number; cls: string; ch?: string }
interface Marker { at: number; m: "pl" | "sg"; before?: string; cls?: string; k?: string }
export interface Run { t: string; c?: string; k?: string; m?: string }

/** Split text at every layer boundary; each piece carries the classes of the layers covering it. */
function buildRuns(text: string, layers: Layer[], markers: Marker[] = []): Run[] {
  const cuts = new Set<number>([0, text.length]);
  for (const l of layers) { cuts.add(Math.max(0, Math.min(text.length, l.start))); cuts.add(Math.max(0, Math.min(text.length, l.end))); }
  for (const m of markers) cuts.add(m.at);
  const pts = [...cuts].sort((a, b) => a - b);
  const runs: Run[] = [];
  for (let i = 0; i < pts.length; i++) {
    const at = pts[i];
    for (const m of markers.filter((x) => x.at === at)) {
      if (m.before !== undefined) runs.push({ t: m.before, c: m.cls, ...(m.k ? { k: m.k } : {}) }); // deleted KJV text shown inline
      else runs.push({ t: "", m: m.m });
    }
    if (i === pts.length - 1) break;
    const s = at, e = pts[i + 1];
    if (e <= s) continue;
    const cover = layers.filter((l) => l.start <= s && l.end >= e && l.end > l.start);
    const cls = [...new Set(cover.map((l) => l.cls))].join(" ");
    const ks = [...new Set(cover.map((l) => l.ch).filter(Boolean))].join(",");
    const prev = runs[runs.length - 1];
    if (prev && !prev.m && prev.c === (cls || undefined) && prev.k === (ks || undefined) && !prev.c?.includes("del")) prev.t += text.slice(s, e);
    else runs.push({ t: text.slice(s, e), ...(cls ? { c: cls } : {}), ...(ks ? { k: ks } : {}) });
  }
  // Pronoun markers belong after their word; place a marker at a run end when it sits at the cut.
  return runs;
}

const plain = (runs: Run[], keepDel = false) => runs.filter((r) => !r.m && (keepDel || !r.c?.includes("del"))).map((r) => r.t).join("");

/** A mark on a verb is right when the change covering it dropped the verb's own subject ("remember ye" -> "remember"). */
export const droppedSubject = (changes: { kjv: { text: string }; update: { start: number; end: number } }[], m: { start: number; end: number }) =>
  changes.some((c) => c.update.start <= m.start && m.end <= c.update.end && /\b(ye|thou)\b/i.test(c.kjv.text));

function overlap(a: [number, number], b: [number, number]): boolean {
  return a[0] < b[1] && b[0] < a[1] || (a[0] === a[1] && b[0] <= a[0] && a[0] <= b[1]);
}

interface VerseBuild { runs: { read: Run[]; kjv: Run[]; inline: Run[] }; issues: string[] }

function buildVerse(kjvText: string, kjvItalics: { start: number; end: number }[], v: any): VerseBuild {
  const issues: string[] = [];
  const text: string = v.text;
  const changes: any[] = v.changes ?? [];
  const K = tokenize(kjvText), U = tokenize(text);
  const al = align(K, U);
  const hs = hunks(K, U, al);

  // Change spans must match the texts they claim.
  for (const c of changes) {
    if (kjvText.slice(c.kjv.start, c.kjv.end) !== c.kjv.text) issues.push(`change ${c.id}: KJV span does not match "${c.kjv.text}"`);
    if (text.slice(c.update.start, c.update.end) !== c.update.text) issues.push(`change ${c.id}: update span does not match "${c.update.text}"`);
  }
  // Pronoun marks must sit on you/your/yours, or on a command's verb whose "ye" or "thou" a change dropped (R1, R5).
  for (const m of v.pronoun_marks ?? []) {
    const w = text.slice(m.start, m.end).toLowerCase();
    if (!["you", "your", "yours"].includes(w) && !droppedSubject(changes, m)) issues.push(`pronoun mark on "${w}" at ${m.start}`);
  }
  // Every textual difference must be covered by a logged change (mechanical or committee).
  const hunkInfo = hs.map((h) => {
    const kr: [number, number] = h.a[0] < h.a[1] ? [K[h.a[0]].start, K[h.a[1] - 1].end] : [h.a[0] < K.length ? K[h.a[0]].start : kjvText.length, h.a[0] < K.length ? K[h.a[0]].start : kjvText.length];
    const ur: [number, number] = h.b[0] < h.b[1] ? [U[h.b[0]].start, U[h.b[1] - 1].end] : [h.b[0] < U.length ? U[h.b[0]].start : text.length, h.b[0] < U.length ? U[h.b[0]].start : text.length];
    const covering = changes.filter((c) => overlap([c.update.start, c.update.end], ur) || overlap([c.kjv.start, c.kjv.end], kr));
    const kind = covering.some((c) => !c.auto) ? "edit" : covering.length ? "mech" : "unlogged";
    if (kind === "unlogged") issues.push(`unlogged difference: "${kjvText.slice(kr[0], kr[1])}" -> "${text.slice(ur[0], ur[1])}"`);
    return { kr, ur, kind, ids: covering.map((c) => c.id).join(",") };
  });

  const marks: Marker[] = (v.pronoun_marks ?? []).map((m: any) => ({ at: m.end, m: m.number }));
  const italicsU: Layer[] = (v.italics ?? []).map((s: any) => ({ ...s, cls: "it" }));
  const italicsK: Layer[] = kjvItalics.map((s) => ({ ...s, cls: "it" }));

  // Read view: KJME with change highlights, italics, number marks.
  const read = buildRuns(text, [
    ...italicsU,
    ...changes.map((c) => ({ start: c.update.start, end: c.update.end, cls: c.auto ? "mech" : `chg cat-${c.category}`, ch: c.id })),
  ], marks);
  // KJV view: original with the replaced words marked.
  const kjv = buildRuns(kjvText, [
    ...italicsK,
    ...changes.map((c) => ({ start: c.kjv.start, end: c.kjv.end, cls: c.auto ? "mech-k" : `chg-k cat-${c.category}`, ch: c.id })),
  ]);
  // Inline diff: KJME, with each changed region preceded by the KJV words it replaced.
  const inline = buildRuns(text, [
    ...italicsU,
    ...hunkInfo.filter((h) => h.ur[1] > h.ur[0]).map((h) => ({ start: h.ur[0], end: h.ur[1], cls: `ins ${h.kind}`, ch: h.ids })),
  ], [
    ...marks,
    ...hunkInfo.filter((h) => h.kr[1] > h.kr[0]).map((h) => ({ at: h.ur[0], m: "pl" as const, before: kjvText.slice(h.kr[0], h.kr[1]), cls: `del ${h.kind}`, k: h.ids || undefined })),
  ]);

  // Verify the runs reproduce the texts exactly.
  if (plain(read) !== text) issues.push("read view does not reproduce the accepted text");
  if (plain(kjv) !== kjvText) issues.push("KJV view does not reproduce the KJV text");
  if (plain(inline) !== text) issues.push("diff view does not reproduce the accepted text");
  const dels = inline.filter((r) => r.c?.includes("del")).map((r) => r.t).join("|");
  const expDels = hunkInfo.filter((h) => h.kr[1] > h.kr[0]).map((h) => kjvText.slice(h.kr[0], h.kr[1])).join("|");
  if (dels !== expDels) issues.push("diff view deletions do not match the alignment");
  return { runs: { read, kjv, inline }, issues };
}

function inlineOnly(kjvText: string, text: string): Run[] {
  const K = tokenize(kjvText), U = tokenize(text);
  const hs = mergeClose(hunks(K, U, align(K, U)), K, U);
  const layers: Layer[] = [], markers: Marker[] = [];
  for (const h of hs) {
    const ur: [number, number] = h.b[0] < h.b[1] ? [U[h.b[0]].start, U[h.b[1] - 1].end] : [h.b[0] < U.length ? U[h.b[0]].start : text.length, 0];
    if (h.b[0] < h.b[1]) layers.push({ start: ur[0], end: ur[1], cls: "ins" });
    if (h.a[0] < h.a[1]) markers.push({ at: ur[0], m: "pl", before: kjvText.slice(K[h.a[0]].start, K[h.a[1] - 1].end), cls: "del" });
  }
  return buildRuns(text, layers, markers);
}


/** Merge diff regions separated by a single shared token, so "robbery" -> "something to grasp" reads as one change. */
function mergeClose(hs: { a: [number, number]; b: [number, number] }[], A?: { norm: string }[], B?: { norm: string }[]) {
  const out: { a: [number, number]; b: [number, number] }[] = [];
  for (const h of hs) {
    const p = out[out.length - 1];
    if (p && h.a[0] - p.a[1] <= 1 && h.b[0] - p.b[1] <= 1) { p.a = [p.a[0], h.a[1]]; p.b = [p.b[0], h.b[1]]; }
    else out.push({ a: [...h.a] as [number, number], b: [...h.b] as [number, number] });
  }
  // Trim tokens shared at both ends of a merged region ("robbery to" -> "something to grasp to" becomes "robbery" -> "something to grasp").
  if (A && B) for (const h of out) {
    while (h.a[1] > h.a[0] && h.b[1] > h.b[0] && A[h.a[1] - 1].norm === B[h.b[1] - 1].norm) { h.a[1]--; h.b[1]--; }
    while (h.a[1] > h.a[0] && h.b[1] > h.b[0] && A[h.a[0]].norm === B[h.b[0]].norm) { h.a[0]++; h.b[0]++; }
  }
  return out.filter((h) => h.a[1] > h.a[0] || h.b[1] > h.b[0]);
}

const latestBy = <T>(xs: T[], key: (x: T) => string) => [...new Map(xs.map((x) => [key(x), x])).values()];

const verseOf = (c: any, vid: string) => c?.verses.find((v: any) => v.id === vid);
const shortRef = (vid: string) => vid.split(".").slice(1).join(":");

/** Each reviewer's comments on each candidate's changes, from the batch's final reviews. */
const commentsOf = (b: any): Comment[] => b.reviews.flatMap((r: any) => Object.entries(r.candidates).flatMap(([candidate, x]: [string, any]) =>
  (x.comments ?? []).map((cc: any) => ({ reviewer: r.reviewer, candidate, ...cc }))));

/** One question per disputed span: its verse, and every distinct answer, with the one a decided passage took. */
function questionsFor(disputed: Disputed[], raw: any[], b: any, recommended: string | null, source: Map<string, SourceVerse>) {
  const prov = raw.find((c) => c.author === "provisional");
  const drafts = raw.filter((c) => c.author === "mechanical" || c.author.startsWith("translator-"));
  const rec = drafts.find((c) => recommended?.includes(c.id))?.id ?? null;
  const winner = b.escalation.status === "resolved" ? raw.find((c) => c.id === b.decision?.winner) : undefined;
  const comments = commentsOf(b);
  return disputed.map((d) => {
    const kjv = source.get(d.verse_id)?.text ?? "";
    const ds: Drafted[] = drafts.map((c) => ({ id: c.id, author: c.author, verse: verseOf(c, d.verse_id) }));
    const choices = choicesFor(d, kjv, verseOf(prov, d.verse_id), ds, comments, rec);
    return { verse: d.verse_id, ref: shortRef(d.verse_id), kjv: d.kjv, choices, chosen: chosenIndex(choices, verseOf(winner, d.verse_id), d) };
  });
}

/** Edits in the provisional text that no question is about: they stand whatever the answer. */
function settledOf(raw: any[], disputed: Disputed[]) {
  const prov = raw.find((c) => c.author === "provisional");
  return (prov?.verses ?? []).flatMap((v: any) => v.changes
    .filter((c: any) => !c.auto && !disputed.some((d) => d.verse_id === v.id && touches(c, d.kjv)))
    .map((c: any) => ({ from: c.kjv.text, to: c.update.text, verse: v.id })));
}

/** A passage that needed a human: the question in plain words, its disputed spans as questions, and what is settled. */
/** "1:3–7", or "1:6" for one verse. */
const span = (ids: string[]) => {
  const [, c, a] = ids[0]!.split("."), b = ids[ids.length - 1]!.split(".")[2];
  return `${c}:${a}${b !== a ? "–" + b : ""}`;
};

/** The first value each source gives for each field: notes written for the human, then the escalation's own. */
const firstOf = (keys: string[], ...sources: any[]) =>
  Object.fromEntries(keys.map((k) => [k, sources.map((s) => s[k]).find((v) => v !== undefined) ?? ""]));

function decisionFor(b: any, raw: any[], rawEsc: any, n: any, source: Map<string, SourceVerse>) {
  const e = b.escalation, disputed: Disputed[] = rawEsc.disputed ?? [];
  const words = firstOf(["question", "context", "why", "rerun", "focus"], n,
    { question: rawEsc.plain_question, context: rawEsc.context, focus: rawEsc.focus_verses },
    { question: e.question, focus: [...new Set(disputed.map((d) => d.verse_id))] });
  const focus: string[] = words.focus.length ? words.focus : [b.verses[0]];
  return {
    batch: b.id, status: e.status, resolved_by: e.resolved_by, resolution: e.resolution, ...(e.bulk ? { bulk: true } : {}),
    verses: b.verses, ...words, passage: `${USFM_NAME.get(b.verses[0].split(".")[0])} ${span(b.verses)}`,
    focus: span(focus), focus_verses: focus, technical: e.question, trigger: e.trigger,
    questions: questionsFor(disputed, raw, b, e.recommended, source), settled: settledOf(raw, disputed),
  };
}

const SOURCE_NAMES: Record<string, string> = { "bible-word-book.json": "Bible Word-Book", "webster-1828.json": "Webster 1828" };
const clipWords = (s: string, n: number) => (s.length > n ? s.slice(0, s.lastIndexOf(" ", n)) + "…" : s);
/** One search hit: a verse with its KJV text, or a dictionary source with its entries. */
const hitLine = (x: any): string => x.entries
  ? `${SOURCE_NAMES[x.source] ?? x.source}: ${clipWords(x.entries.map((e: any) => e.text).join(" "), 300)}`
  : `${x.verse_id}: ${x.kjv}`;
const hitsSummary = (r: any): string => r.results.length ? r.results.map(hitLine).slice(0, 4).join("\n\n") : "Nothing found.";

/** A lookup's result in a few lines for the reader. */
export function lookupSummary(r: any): string {
  if (r?.omitted) return String(r.omitted);
  if (r?.words) return r.words.map((w: any) => `${w.surface} ${w.strongs} "${w.lemma_gloss}"`).join(" · ");
  if (r?.results) return hitsSummary(r);
  if (r?.definition) return `${r.lemma} (${r.strongs}): ${r.definition}`;
  return JSON.stringify(r).slice(0, 400);
}

/** A batch's own escalation: not a glossary conflict, and not a doubted word, which is asked once per word. */
const onBatch = (e: any) => e.trigger !== "glossary_conflict" && e.trigger !== "doubt_question";

/**
 * Doubted words, one card per question: every verse the run has it in, as the accepted text reads, split around
 * the word. Answered from the card, once, for every verse; a resolved card carries the answer it got.
 */
export function wordsFor(escById: any[], accepted: Record<string, any>, source: Map<string, SourceVerse>) {
  const byQ = new Map<string, any[]>();
  for (const e of escById.filter((x: any) => x.trigger === "doubt_question" && x.question_id)) byQ.set(e.question_id, [...(byQ.get(e.question_id) ?? []), e]);
  return [...byQ].map(([id, es]) => {
    const verses = es.flatMap((e) => (e.disputed ?? []).map((d: Disputed) => wordVerse(e, d, accepted, source)));
    verses.sort((a, b) => a.verse.localeCompare(b.verse, undefined, { numeric: true }));
    const answers = es.flatMap((e) => e.answers ?? []);
    return {
      id, key: id.replace(/^Q-/, "").replace(/-/g, " "), status: es.some((e) => e.status === "open") ? "open" : "resolved",
      ...(es.some((e) => e.bulk) ? { bulk: true } : {}),
      forms: [...new Set(verses.map((v) => v.kjv.toLowerCase()))],
      escalations: es.map((e) => e.id), verses,
      answer: answers.length ? [...new Map(answers.map((a: any) => [a.kjv.toLowerCase(), { kjv: a.kjv.toLowerCase(), wording: a.wording }])).values()] : null,
    };
  });
}

/** One verse of a doubted word: the accepted text split around it, and what the translator asked. */
function wordVerse(e: any, d: Disputed, accepted: Record<string, any>, source: Map<string, SourceVerse>) {
  const text = accepted[d.verse_id]?.text ?? "";
  const kjv = source.get(d.verse_id)?.text ?? "";
  const question = String(e.question ?? "").replace(/^.*?a translator doubted it: /, "");
  return { verse: d.verse_id, ref: ref(d.verse_id), batch: e.batch_id, kjv: d.kjv, question, status: e.status, parts: split(kjv, text, d.kjv) ?? around(text, answered(e, d)) };
}

/** The wording a person gave this verse, once the accepted text has it in place of the word. */
const answered = (e: any, d: Disputed): string | null => (e.answers ?? []).find((a: any) => a.verse_id === d.verse_id && a.kjv === d.kjv)?.wording ?? null;

/** The text split around a wording it has, or whole when it has none. */
function around(text: string, wording: string | null): [string, string, string] {
  const i = wording ? text.toLowerCase().indexOf(wording.toLowerCase()) : -1;
  return i < 0 ? [text, "", ""] : [text.slice(0, i), text.slice(i, i + wording!.length), text.slice(i + wording!.length)];
}

/** The judge's pre-answers by kind and item: what a card offers the person, never what it saves. */
function judgedOf(answers: PreAnswer[]): Map<string, any> {
  const m = new Map<string, any>();
  for (const a of answers) m.set(`${a.kind}|${a.item}`, { answer: a.answer, reason: a.reason, rule: a.rule, confidence: a.confidence, pile: pileOf(a) });
  return m;
}

/** Proposed glossary entries a person has not ruled on, grouped by form, with the form's other entries beside them. */
function proposalsFor(entries: any[], source: Map<string, SourceVerse>, judged: Map<string, any>) {
  return glossaryItems(entries).map((g) => ({
    id: g.id, kjv_form: g.kjv_form, existing: g.existing, judge: judged.get(`glossary|${g.id}`) ?? null,
    entries: g.entries.map((e) => ({ ...e, examples: e.examples.map((id) => ({ id, ref: ref(id), kjv: source.get(id)?.text ?? null })) })),
  }));
}

/** A verse as it reads now, split around where the form sits: [before, the form's wording now, after]. */
function driftParts(kjv: string, v: { text: string; changes?: any[] }, form: string): [string, string, string] {
  const p = placeIn(kjv, v, form), text = v.text;
  return p ? [text.slice(0, p.start), text.slice(p.start, p.end), text.slice(p.end)] : [text, "", ""];
}

/** Consistency drift groups, sampled as the judge saw them, each verse as it reads now. */
function driftsFor(records: any[], accepted: Record<string, any>, source: Map<string, SourceVerse>, judged: Map<string, any>) {
  return latestBy(records, (r: any) => r.group.id).map((rec: any) => {
    const it = driftItem(rec), open = rec.status !== "ruled";
    return {
      id: it.id, kjv_form: it.kjv_form, total: it.total, status: open ? "open" : "resolved", patched: it.patched,
      ruling: rec.ruling ?? null, judge: open ? judged.get(`drift|${it.id}`) ?? null : null,
      verses: it.verses.map((v) => {
        const kjv = source.get(v.id)?.text ?? v.kjv;
        return { id: v.id, ref: ref(v.id), kjv, parts: driftParts(kjv, accepted[v.id] ?? { text: v.text ?? "" }, it.kjv_form) };
      }),
    };
  });
}

export function buildViewerData(store: Store, source: Map<string, SourceVerse>) {
  const accepted: Record<string, any> = existsSync(store.path("accepted.json")) ? readJson(store.path("accepted.json")) : {};
  const decisions = store.all("decisions");
  const reviews = store.all("reviews");
  const escal = store.all("escalations");
  const candidatesAll = store.all("candidates");
  const lookupsAll = store.all("lookups");
  const events = store.all("events").filter((e) => e.type === "agent_call");
  const gPath = store.state.glossary ? join(store.dir, store.state.glossary) : store.path("glossary.json");
  const glossaryFile = existsSync(gPath) ? readJson(gPath) : { entries: [] };

  // Latest decision per batch (human resolutions come after the coordinator's).
  const decisionOf = new Map<string, any>();
  for (const d of decisions) decisionOf.set(d.batch_id, d);
  // Latest escalation state per escalation id.
  const escById = latestBy(escal, (e: any) => e.id);
  const openEsc = escById.filter((e: any) => e.status === "open");

  const verses: any[] = [];
  const issuesAll: { verse: string; issue: string }[] = [];
  const ordered = Object.values(accepted).sort((a: any, b: any) => {
    const [, ca, va] = a.id.split("."), [, cb, vb] = b.id.split(".");
    return +ca - +cb || +va - +vb;
  });
  const usedLookups = new Set<string>();
  for (const v of ordered as any[]) {
    const src = source.get(v.id);
    if (!src) continue;
    const built = buildVerse(src.text, src.italics, v);
    built.issues.forEach((i) => issuesAll.push({ verse: v.id, issue: i }));
    for (const c of v.changes ?? []) for (const e of c.evidence ?? []) usedLookups.add(e.lookup_id);
    const [, ch, vs] = v.id.split(".");
    verses.push({
      id: v.id, ref: ref(v.id), ch: +ch, v: +vs, status: v.status, batch: v.batch_id, decision: v.decision_id,
      runs: built.runs, issues: built.issues,
      changes: (v.changes ?? []).map((c: any) => ({ id: c.id, kjv: c.kjv.text, update: c.update.text, category: c.category, reason: c.reason, glossary_id: c.glossary_id, auto: !!c.auto, uncertain: !!c.uncertain, evidence: c.evidence ?? [] })),
    });
  }

  const batches: Record<string, any> = {};
  for (const bid of new Set(verses.map((v) => v.batch))) {
    const d = decisionOf.get(bid);
    const verseIds = verses.filter((v) => v.batch === bid).map((v) => v.id);
    const cands = latestBy(candidatesAll.filter((c) => c.batch_id === bid), (c: any) => c.id);
    const winnerAuthor = d?.winner ? cands.find((c: any) => c.id === d.winner)?.author : null;
    // Final round per reviewer
    const revs: any[] = [];
    for (const reviewer of ["reviewer-scorer", "reviewer-meaning-auditor"]) {
      const rs = reviews.filter((r) => r.batch_id === bid && r.reviewer === reviewer);
      // Only reviews from the run that produced the current decision: take the last round-1 and its following round-2.
      const lastR1 = rs.map((r, i) => [r, i] as const).filter(([r]) => r.round === 1).pop();
      if (!lastR1) continue;
      const after = rs.slice(lastR1[1]);
      const final = after.filter((r) => r.round === 2).pop() ?? lastR1[0];
      const byCand: Record<string, any> = {};
      for (const c of final.candidates ?? []) {
        const id = final.label_map?.[c.label];
        if (!id) continue;
        const s = c.scores;
        const w = s && ["S1", "S2", "S3", "S4"].every((k) => typeof s[k] === "number") ? +((s.S1 * 0.4 + s.S2 * 0.3 + s.S3 * 0.2 + s.S4 * 0.1) / 5).toFixed(3) : null;
        byCand[id] = { gates: c.gates, scores: s ?? null, weighted: w, notes: c.gate_notes ?? [], comments: c.change_comments ?? [] };
      }
      revs.push({ reviewer, round: final.round, id: final.id, summary: final.summary, candidates: byCand });
    }
    const candidates = cands.filter((c: any) => c.author !== "coordinator" || c.id === d?.winner).map((c: any) => ({
      id: c.id, author: c.author, eligible: d?.eligible?.includes(c.id) ?? null, passed_checks: c.eligible ?? null,
      verses: Object.fromEntries(c.verses.filter((x: any) => verseIds.includes(x.id)).map((x: any) => [x.id, { text: x.text, runs: inlineOnly(source.get(x.id)!.text, x.text) }])),
    }));
    const esc = openEsc.filter((e: any) => e.batch_id === bid && onBatch(e)).pop()
      ?? escById.filter((e: any) => e.batch_id === bid && e.status === "resolved" && onBatch(e)).pop() ?? null;
    batches[bid] = {
      id: bid, verses: verseIds,
      decision: d ? { id: d.id, outcome: d.outcome, winner: d.winner, winner_author: winnerAuthor, decided_by: d.decided_by, confidence: d.confidence, rationale: d.rationale, debate: d.debate, eligible: d.eligible, supersedes: d.supersedes ?? null, at: d.at } : null,
      reviews: revs, candidates,
      escalation: esc ? { id: esc.id, status: esc.status, trigger: esc.trigger, question: esc.question, options: esc.options ?? [], recommended: esc.recommended_candidate ?? esc.recommendation ?? null, resolved_by: esc.resolved_by ?? null, resolution: esc.resolution ?? null, ...(esc.bulk ? { bulk: true } : {}) } : null,
    };
  }

  const lookups: Record<string, any> = {};
  for (const l of lookupsAll) if (usedLookups.has(l.lookup_id)) {
    lookups[l.lookup_id] = { agent: l.agent, query: l.query, summary: lookupSummary(l.result).slice(0, 900) };
  }

  const glossary = (glossaryFile.entries ?? []).filter((e: any) => e.status !== "proposed" || (e.uses ?? 0) > 0)
    .map((e: any) => ({ id: e.id, kjv_form: e.kjv_form, forms: e.forms ?? [], sense: e.sense, update: e.update, category: e.category, status: e.status, uses: e.uses ?? 0, examples: e.examples ?? [], notes: e.notes ?? "", seed: e.created_in === "seed" }))
    .sort((a: any, b: any) => a.kjv_form.localeCompare(b.kjv_form));

  const spend = events.reduce((s, e) => s + (e.cost_usd ?? 0), 0);
  const wins: Record<string, number> = {};
  for (const b of Object.values(batches)) {
    const k = b.escalation?.status === "open" ? "pending human" : b.decision?.decided_by && b.decision.decided_by !== "coordinator" ? "human editor" : b.decision?.outcome === "merge" ? "merge" : (b.decision?.winner_author ?? "unknown").replace("translator-", "");
    wins[k] = (wins[k] ?? 0) + 1;
  }
  const books = [...new Set(verses.map((v) => v.id.split(".")[0]))];
  // Decisions: for each escalated passage, one question per disputed span, and each distinct answer to it.
  const notesPath = store.path("escalation-notes.json");
  const notes: Record<string, any> = existsSync(notesPath) ? readJson(notesPath) : {};
  const decisionsOut: any[] = [];
  for (const b of Object.values(batches) as any[]) {
    if (!b.escalation) continue;
    const raw = latestBy(candidatesAll.filter((c) => c.batch_id === b.id), (c: any) => c.id);
    const rawEsc = escById.find((x: any) => x.id === b.escalation.id) ?? {};
    decisionsOut.push(decisionFor(b, raw, rawEsc, notes[b.id] ?? {}, source));
  }
  decisionsOut.sort((a, b) => a.batch.localeCompare(b.batch, undefined, { numeric: true }));

  const shared = store.state.glossary ? readJsonl<PreAnswer>(glossaryJudgePath(gPath)) : [];
  const judged = judgedOf(withGlossaryAnswers(store.all("judge_answers"), shared));
  for (const d of decisionsOut) d.judge = d.status === "open" ? judged.get(`held|${d.batch}`) ?? null : null;
  const words = wordsFor(escById, accepted, source).map((w) => ({ ...w, judge: w.status === "open" ? judged.get(`word|${w.id}`) ?? null : null }));
  const proposals = proposalsFor(glossaryFile.entries ?? [], source, judged);
  const drifts = driftsFor(store.all("consistency"), accepted, source, judged);

  return {
    decisions: decisionsOut,
    words,
    proposals,
    drifts,
    run: {
      id: store.state.run_id, generated: new Date().toISOString(), spend_usd: +spend.toFixed(3),
      verses: verses.length, accepted: verses.filter((v) => v.status === "accepted").length, pending: verses.filter((v) => v.status !== "accepted").length,
      batches: Object.keys(batches).length, debated: Object.values(batches).filter((b: any) => b.decision?.debate?.ran).length,
      open_escalations: openEsc.filter(onBatch).length, open_words: words.filter((w) => w.status === "open").length, glossary_conflicts: openEsc.filter((e: any) => e.trigger === "glossary_conflict").length,
      changes: verses.reduce((s, v) => s + v.changes.filter((c: any) => !c.auto).length, 0), mechanical: verses.reduce((s, v) => s + v.changes.filter((c: any) => c.auto).length, 0),
      wins, verification: { checked: verses.length, issues: issuesAll },
    },
    book: books.map((b) => USFM_NAME.get(b) ?? b).join(", "),
    chapters: [...new Set(verses.map((v) => v.ch))],
    verses, batches, glossary, lookups, rules: ruleBook(join(import.meta.dir, "..", "..")),
  };
}

/** Write the run's viewer data (viewer-data.json) and its verification next to the record. */
export function writeViewer(store: Store, source: Map<string, SourceVerse>): { path: string; issues: number; data: ReturnType<typeof buildViewerData> } {
  const data = buildViewerData(store, source);
  const path = store.path("viewer-data.json");
  writeFileSync(path, JSON.stringify(data) + "\n");
  writeFileSync(store.path("viewer-verification.json"), JSON.stringify(data.run.verification, null, 2));
  return { path, issues: data.run.verification.issues.length, data };
}

/** The glossary proposals every book shares, written once beside the books instead of into each. */
const GLOSSARY_FILE = "glossary.json";

interface ManifestBook { code: string; book: string; run: string; file: string; verses: number; edits: number; open: number; generated: string }

/** Cards a person still has to answer in a book: held passages, doubted words and drift groups. Glossary proposals are shared, so not counted. */
export const openCards = (d: { decisions: { status: string }[]; words: { status: string }[]; drifts: { status: string }[] }) =>
  [...d.decisions, ...d.words, ...d.drifts].filter((x) => x.status === "open").length;

/** The book a run covers; a run with no batches has nothing to export. */
function runCode(store: Store): string {
  const code = bookOfRun(store.state);
  if (!code) throw new Error("run has no accepted verses to export");
  return code;
}

/**
 * Write a run's book into the viewer's data and manifest. A book already there from another run is not replaced
 * unless `replace` is set (A1-8): a stale page or command would otherwise put an older run over a newer one.
 */
export function exportViewer(store: Store, source: Map<string, SourceVerse>, outDir: string, replace = false): { file: string; issues: number } {
  const manifestPath = join(outDir, "index.json");
  const manifest: { books: ManifestBook[] } = existsSync(manifestPath) ? readJson(manifestPath) : { books: [] };
  const code = runCode(store);
  const clash = replace ? null : manifestClash(manifest.books, code, store.state.run_id);
  if (clash) throw new Error(clash);
  const { data, issues } = writeViewer(store, source);
  mkdirSync(outDir, { recursive: true });
  const file = `${code}.json`;
  const { proposals, ...book } = data;
  writeFileSync(join(outDir, file), JSON.stringify(book) + "\n");
  writeFileSync(join(outDir, GLOSSARY_FILE), JSON.stringify({ proposals }) + "\n");
  const entry: ManifestBook = {
    code, book: data.book, run: data.run.id, file, verses: data.verses.length,
    edits: data.verses.reduce((n: number, v: any) => n + v.changes.filter((c: any) => !c.auto).length, 0), open: openCards(data), generated: data.run.generated,
  };
  manifest.books = [...manifest.books.filter((b) => b.code !== code), entry];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  return { file: join(outDir, file), issues };
}
