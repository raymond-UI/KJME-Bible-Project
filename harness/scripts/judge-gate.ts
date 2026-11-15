#!/usr/bin/env bun
// Blind judge gate on a run's accepted batches (wave 1 judge review). A batch whose accepted text has an error goes
// back to the queue once, and the retry sees the findings; an error after the retry escalates it (`judge_error`).
// Resume the run afterwards to redo the queued batches, then run this again.
//
//   bun scripts/judge-gate.ts --run runs/wave2-GEN [--bin claude] [--model claude-fable-5-2] [--effort high] [--parallel 4]
//
// Runs locally through headless `claude -p` on the subscription. Each verdict is in record/judge.jsonl.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadRun, type V } from "../src/compare.js";
import { askClaude, findingsOf, judgeJson, singlePrompt, singleSystem, type Finding } from "../src/judge.js";
import { Store } from "../src/store.js";
import { newId, now, pool, readJson } from "../src/util.js";

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1]! : d; };
const DIR = resolve(arg("run") ?? "");
if (!arg("run")) throw new Error("Give --run <run dir>");
const store = new Store(DIR, "");
const run = loadRun(DIR);
const systemFile = store.path("judge-system.md");
writeFileSync(systemFile, singleSystem(readFileSync(join(import.meta.dir, "..", "..", "rules", "update-rules.md"), "utf8")));
const ask = (user: string) => askClaude({ bin: arg("bin", "claude")!, model: arg("model", "claude-fable-5-2")!, effort: arg("effort", "high")!, systemFile }, user);

const acceptedPath = store.path("accepted.json");
const accepted: Record<string, any> = readJson(acceptedPath);
const judged = new Set(store.all("judge").map((j) => `${j.batch_id}|${j.decision_id}`));
const retried = new Set(store.all("judge_retries").map((r) => r.batch_id));
const byBatch = new Map<string, V[]>();
for (const v of run.verses) byBatch.set(v.batch, [...(byBatch.get(v.batch) ?? []), v]);
const decisionOf = (vs: V[]) => accepted[vs[0]!.id]?.decision_id as string;
const todo = [...byBatch].filter(([b, vs]) => store.batchState(b) === "accepted" && !judged.has(`${b}|${decisionOf(vs)}`));
console.log(`${todo.length} accepted batches to judge in ${run.run}`);

/** The verse a finding names ("11:11"), as an id. */
const verseOf = (vs: V[], f: Finding) => (vs.find((v) => v.ref.endsWith(` ${f.verse}`)) ?? vs[0]!).id;

function escalate(b: string, vs: V[], decisionId: string, errors: Finding[]): void {
  const disputed = errors.map((f) => ({ verse_id: verseOf(vs, f), kjv: f.kjv }));
  const question = errors.map((f) => `${verseOf(vs, f)} "${f.kjv}" → "${f.text}": ${f.why}${f.fix ? ` The judge would write: "${f.fix}".` : ""}`).join(" ");
  store.add("escalations", { id: newId("E"), batch_id: b, decision_id: decisionId, trigger: "judge_error", question, disputed, focus_verses: [...new Set(disputed.map((d) => d.verse_id))], options: [], recommendation: null, status: "open", at: now() });
  for (const v of vs) accepted[v.id] = { ...accepted[v.id], status: "pending_human" };
  writeFileSync(acceptedPath, JSON.stringify(accepted, null, 2));
  store.setBatch(b, "escalated");
}

let cost = 0, retry = 0, esc = 0;
await pool(todo, Number(arg("parallel", "4")), async ([b, vs]) => {
  const r = await judgeJson(ask, singlePrompt(vs, (v) => run.text.get(v.id)!.t));
  cost += r.cost;
  const findings = findingsOf(r.json), errors = findings.filter((f) => f.severity === "error"), decisionId = decisionOf(vs);
  store.add("judge", { batch_id: b, decision_id: decisionId, scores: r.json.scores, summary: r.json.summary, findings, at: now() });
  if (!errors.length) return console.log(`  ${b}: no error`);
  if (!retried.has(b)) {
    store.add("judge_retries", { batch_id: b, decision_id: decisionId, findings: errors, at: now() });
    store.setBatch(b, "queued");
    retry++;
    return console.log(`  ${b}: ${errors.length} error(s), queued for a retry`);
  }
  escalate(b, vs, decisionId, errors);
  esc++;
  console.log(`  ${b}: ${errors.length} error(s) after the retry, escalated`);
});
console.log(`Queued ${retry}, escalated ${esc}. Cost $${cost.toFixed(2)} (subscription).${retry ? " Resume the run to redo the queued batches." : ""}`);
