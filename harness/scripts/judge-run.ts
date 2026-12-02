#!/usr/bin/env bun
// Blind judge pass over finished runs: each passage's final text against the KJV, judged by a model that sees only
// the two texts and the update rules, never the reasons, reviews or who made the text.
//
//   bun scripts/judge-run.ts --runs runs/main-rut-1,runs/main-jud [--model claude-fable-5-2] [--effort high] [--out <dir>]
//
// Runs locally through headless `claude -p` on the subscription. Writes findings.json and report.md to --out.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { loadRun, type V } from "../src/compare.js";
import { askClaude, findingsOf, judgeJson, judgeTally, singlePrompt, singleSystem, type Finding } from "../src/judge.js";
import { pool } from "../src/util.js";

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1]! : d; };
const MODEL = arg("model", "claude-fable-5-2")!, EFFORT = arg("effort", "high")!, PAR = Number(arg("parallel", "4"));
const OUT = resolve(arg("out", join(import.meta.dir, "..", "runs", `judge-${new Date().toISOString().slice(0, 10)}`))!);
const ROOT = join(import.meta.dir, "..", "..");
const RUNS = String(arg("runs", "")).split(",").filter(Boolean).map((r) => resolve(r));
if (!RUNS.length) throw new Error("Give --runs <run dir>[,<run dir>…]");

const SYSTEM = singleSystem(readFileSync(join(ROOT, "rules", "update-rules.md"), "utf8"));
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "system.md"), SYSTEM);
const ask = (user: string) => askClaude({ bin: arg("bin", "claude")!, model: MODEL, effort: EFFORT, systemFile: join(OUT, "system.md") }, user);

interface Job { run: string; book: string; batch: string; vs: V[]; text: (v: V) => string; pending: boolean }
const jobs: Job[] = RUNS.flatMap((dir) => {
  const r = loadRun(dir), by = new Map<string, V[]>();
  for (const v of r.verses) by.set(v.batch, [...(by.get(v.batch) ?? []), v]);
  return [...by].map(([batch, vs]) => ({
    run: basename(dir), book: vs[0]!.ref.replace(/ \d+:\d+$/, ""), batch, vs, text: (v: V) => r.text.get(v.id)!.t,
    pending: vs.some((v) => r.text.get(v.id)!.pending),
  }));
});
console.log(`${RUNS.length} runs, ${jobs.length} passages, judged by ${MODEL} (${EFFORT})`);

const out: { run: string; book: string; batch: string; refs: string; pending: boolean; scores?: Record<string, number>; summary?: string; findings: Finding[] }[] = [];
let cost = 0;
await pool(jobs, PAR, async (j) => {
  const r = await judgeJson(ask, singlePrompt(j.vs, j.text));
  cost += r.cost;
  const findings = findingsOf(r.json);
  out.push({ run: j.run, book: j.book, batch: j.batch, refs: `${j.vs[0]!.ref}–${j.vs.at(-1)!.ref.replace(/^.* /, "")}`, pending: j.pending, scores: r.json.scores, summary: r.json.summary, findings });
  console.log(`  ${j.batch}: ${findings.map((f) => f.severity[0]).join("") || "clean"}`);
});
out.sort((a, b) => a.batch.localeCompare(b.batch, undefined, { numeric: true }));

const t = judgeTally(out);
writeFileSync(join(OUT, "findings.json"), JSON.stringify({ model: MODEL, effort: EFFORT, runs: RUNS.map((r) => basename(r)), ...t, cost_usd: +cost.toFixed(2), passages: out }, null, 2));

const md = [`# Judge pass`, ``, `${MODEL}, effort ${EFFORT}, blind. Runs: ${RUNS.map((r) => basename(r)).join(", ")}.`, ``,
  `Errors ${t.count.error} · concerns ${t.count.concern} · suggestions ${t.count.suggestion}. Mean fidelity ${t.scores.fidelity}, clarity ${t.scores.clarity}, restraint ${t.scores.restraint}.`, ``,
  ...[false, true].map((p) => { const ps = out.filter((x) => x.pending === p), c = judgeTally(ps).count;
    return `- ${p ? "Pending a human (judged on the held-back text)" : "Accepted"}: ${ps.length} passages, errors ${c.error} · concerns ${c.concern} · suggestions ${c.suggestion}.`; }), ``];
for (const p of out) {
  md.push(`## ${p.refs} (${p.batch})${p.pending ? " · pending a human" : ""}`, ``, p.summary ?? "", ``);
  for (const f of p.findings) md.push(`- **${f.severity}** ${f.verse} "${f.kjv}" → "${f.text}": ${f.why}${f.fix ? ` Fix: "${f.fix}".` : ""}`);
  md.push(``);
}
writeFileSync(join(OUT, "report.md"), md.join("\n"));
console.log(`Errors ${t.count.error}, concerns ${t.count.concern}, suggestions ${t.count.suggestion}. Cost $${cost.toFixed(2)} (subscription). Written to ${OUT}`);
