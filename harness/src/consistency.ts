// Stage 10 (pilot form): code finds drift groups, the consistency editor judges each one.
// Patches are recorded and checked, not applied: a human reviews them in the pilot.
import { existsSync } from "node:fs";
import { readJson, now } from "./util.js";
import { StopRun } from "./llm.js";
import { tokenize } from "./text.js";
import { materialize } from "./checks.js";
import { pretagVerse } from "./pretag.js";
import type { PipelineCtx } from "./pipeline.js";

/** At most this many verses go to the editor per group. */
const GROUP_MAX = 12;

/**
 * The verses shown for a drift group: every rendering is represented, taken in turn, up to GROUP_MAX. A plain
 * slice of the first 12 could leave a rendering out entirely, and the editor would never see the drift.
 */
export function sampleGroup(renderings: Map<string, string[]>, max = GROUP_MAX): { ids: string[]; total: number } {
  const all = [...new Set([...renderings.values()].flat())];
  const queues = [...renderings.values()].map((v) => [...v]);
  const ids: string[] = [];
  while (ids.length < Math.min(max, all.length)) {
    for (const q of queues) {
      while (q.length && ids.includes(q[0]!)) q.shift();
      if (q.length && ids.length < max) ids.push(q.shift()!);
    }
  }
  return { ids, total: all.length };
}

const padded = (t: string) => " " + tokenize(t).map((x) => x.norm).join(" ") + " ";

/** Kept occurrences: the KJV form appears in a verse but was not changed there. A wider change ("unto Abram" ->
 * "to Abram") changed the form too, so it is not kept. */
function markKept(key: string, m: Map<string, string[]>, verses: any[], kjvText: (id: string) => string): void {
  const k = " " + key + " ";
  for (const v of verses) {
    if (!padded(kjvText(v.id)).includes(k)) continue;
    if ([...m.values()].some((ids) => ids.includes(v.id))) continue;
    if ((v.changes ?? []).some((c: any) => padded(c.kjv.text).includes(k) && !padded(c.update.text).includes(k))) continue;
    m.set("(kept)", [...(m.get("(kept)") ?? []), v.id]);
  }
}

export async function consistencyPass(ctx: PipelineCtx, book: string): Promise<number> {
  const p = ctx.store.path("accepted.json");
  if (!existsSync(p)) return 0;
  const accepted: Record<string, any> = readJson(p);
  const verses = Object.values(accepted).filter((v: any) => v.id.startsWith(book + ".") && v.status === "accepted");
  const renderings = new Map<string, Map<string, string[]>>(); // kjv key -> update -> verse ids
  for (const v of verses) for (const c of v.changes ?? []) {
    if (c.auto || /^pronoun_|^verb_form$/.test(c.category)) continue; // mechanical forms are uniform by construction
    const key = tokenize(c.kjv.text).map((t) => t.norm).join(" ");
    const m = renderings.get(key) ?? new Map();
    const u = c.update.text.toLowerCase();
    m.set(u, [...(m.get(u) ?? []), v.id]);
    renderings.set(key, m);
  }
  for (const [key, m] of renderings) markKept(key, m, verses, (id) => ctx.source.get(id)!.text);
  const groups = [...renderings].filter(([, m]) => m.size > 1);
  let n = 0;
  for (const [key, m] of groups) {
    const { ids, total } = sampleGroup(m);
    if (total > ids.length) ctx.log(`consistency: "${key}" has ${total} verses; the editor sees ${ids.length}, every rendering included`);
    // The id is fixed by book and form, so a re-run's input is identical and the replay cache answers it (A1-9).
    const group = {
      id: `G-${book}-${key.replace(/\s+/g, "-")}`, type: "divergent_rendering", kjv_form: key, verses_total: total,
      verses: ids.map((id) => ({ verse_id: id, batch_id: accepted[id].batch_id, kjv_text: ctx.source.get(id)!.text, accepted_text: accepted[id].text, changes: (accepted[id].changes ?? []).filter((c: any) => !c.auto).map((c: any) => ({ kjv: c.kjv.text, update: c.update.text, category: c.category, reason: c.reason, glossary_id: c.glossary_id })) })),
      renderings: Object.fromEntries(m),
    };
    const glossary = ctx.glossary.relevant(ids.map((id) => ctx.source.get(id)!)).filter((g) => g.kjv_form.toLowerCase() === key || (g.forms ?? []).some((f) => f.toLowerCase() === key));
    ctx.log(`consistency: "${key}" ${JSON.stringify(Object.fromEntries([...m].map(([u, v]) => [u, v.length])))}`);
    let out: any;
    try { out = await ctx.agents.run("consistency-editor", { book, group, glossary }, { batch_id: `${book}.consistency`, purpose: "consistency" }); }
    catch (e: any) { if (e instanceof StopRun) throw e; ctx.log(`  failed: ${e.message}`); continue; }
    const checks = (out.patches ?? []).map((pt: any) => {
      const src = ctx.source.get(pt.verse_id);
      if (!src) return { verse_id: pt.verse_id, passed: false, detail: "unknown verse" };
      const v = pretagVerse(src, ctx.tables, ctx.locked, ctx.glossary);
      const r = materialize({ verses: [{ id: pt.verse_id, text: pt.text, changes: pt.changes ?? [] }] }, { id: `patch-${pt.verse_id}`, batch_id: accepted[pt.verse_id]?.batch_id, author: "consistency-editor", attempt: 1 }, [v], ctx.tables, ctx.glossary);
      return { verse_id: pt.verse_id, passed: r.report.passed, failures: r.report.results.filter((x) => x.severity === "hard").map((x) => x.detail) };
    });
    ctx.store.add("consistency", { group, result: out, patch_checks: checks, status: out.verdict === "patch" ? "patch_pending_review" : "no_change", at: now() });
    n++;
  }
  return n;
}
