#!/usr/bin/env bun
// The judge's pre-answers for a review round: for each open doubted word, held batch, glossary proposal and
// consistency drift group, a proposed answer with a reason and a confidence. Nothing is applied; the viewer shows
// them pre-filled for the person to confirm, change or reject. Resumes: items already answered are skipped.
//
//   bun scripts/judge-answers.ts --run main-GEN [--kinds word,held,glossary,drift] [--limit N] [--parallel 4]
//     [--model claude-fable-5-2] [--effort high] [--bin claude] [--dry: list what would be asked, ask nothing]
//
// Runs locally through headless `claude -p` on the subscription. Writes record/judge_answers.jsonl in the run.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { answerFits, confidenceOf, driftItem, glossaryItems, sigOf, glossaryJudgePath, headwordsOf, heldItems, KINDS, pileOf, promptFor, readAnswer, SURE, versesOf, wordItems, type Evidence, type Item, type Kind, type PreAnswer } from "../src/answering.js";
import { askClaude, judgeJson, singleSystem } from "../src/judge.js";
import { acceptedMap } from "../src/pipeline.js";
import { Reference } from "../src/reference.js";
import { loadOsis } from "../src/source.js";
import { Store } from "../src/store.js";
import { loadEnglish } from "../src/survey.js";
import { appendJsonl, now, pool, readJson, readJsonl } from "../src/util.js";
import { buildViewerData } from "../src/viewer.js";

const arg = (k: string, d?: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1]! : d; };
const HARNESS = join(import.meta.dir, ".."), ROOT = join(HARNESS, "..");
const RUN = arg("run");
if (!RUN) throw new Error("Give --run <run id>");
const MODEL = arg("model", "claude-fable-5-2")!, EFFORT = arg("effort", "high")!, PAR = Number(arg("parallel", "4"));
const LIMIT = Number(arg("limit", "0")) || Infinity;
const WANT = (arg("kinds", KINDS.join(",")) as string).split(",") as Kind[];

const store = new Store(join(HARNESS, "runs", RUN), RUN);
const source = loadOsis(join(HARNESS, "data", "source", "eng-kjv.osis.xml"));
const config = readJson(join(HARNESS, store.state.config ?? "pilot.config.json"));
const reference = new Reference(join(ROOT, config.reference?.path ?? "reference/data"), source, () => acceptedMap(store));
const english = loadEnglish(join(ROOT, config.reference?.path ?? "reference/data", "english"));
const glossaryPath = store.state.glossary ? join(store.dir, store.state.glossary) : store.path("glossary.json");

const data = buildViewerData(store, source);
const consistency = existsSync(store.path("record/consistency.jsonl")) ? store.all("consistency") : [];
const all: Item[] = [
  ...(WANT.includes("word") ? wordItems(data.words, source) : []),
  ...(WANT.includes("held") ? heldItems(data.decisions, source) : []),
  ...(WANT.includes("glossary") ? glossaryItems(readJson(glossaryPath).entries) : []),
  ...(WANT.includes("drift") ? [...new Map(consistency.map((r: any) => [r.group.id, r])).values()].map((r) => driftItem(r)) : []),
];
// A shared glossary's answers live beside it, so every book sharing it shows them in the viewer.
const sharedFile = store.state.glossary ? glossaryJudgePath(glossaryPath) : null;
const answers = () => [...store.all<PreAnswer>("judge_answers"), ...(sharedFile ? readJsonl<PreAnswer>(sharedFile).filter((a) => a.kind === "glossary") : [])];
const record = (a: PreAnswer) => (a.kind === "glossary" && sharedFile ? appendJsonl(sharedFile, a) : store.add("judge_answers", a));
// The latest answer per item counts only while it still fits: a glossary form whose proposals changed is asked again.
const latest = new Map(answers().map((a) => [`${a.kind}|${a.item}`, a]));
const todo = all.filter((it) => { const a = latest.get(`${it.kind}|${it.id}`); return !a || !answerFits(it, a); }).slice(0, LIMIT);
console.log(`${all.length} items, ${todo.length} to answer, by ${MODEL} (${EFFORT})`);
if (process.argv.includes("--dry")) { for (const it of todo) console.log(`  ${it.kind} ${it.id}`); process.exit(0); }

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, s.lastIndexOf(" ", n)) + "…" : s);
function evidence(it: Item): Evidence {
  const dictionary = headwordsOf(it).flatMap((w) => [
    ...(english.wordBook[w] ?? []).slice(0, 2).map((e) => `Bible Word-Book, ${e.headword}: ${clip(e.text, 500)}`),
    ...(english.webster[w] ?? []).slice(0, 2).map((e) => `Webster 1828, ${e.headword}: ${clip(e.text, 400)}`),
  ]);
  return { dictionary, original: versesOf(it).map((id) => reference.originalCompact(id)) };
}

const systemFile = store.path("judge-answers-system.md");
writeFileSync(systemFile, `${singleSystem(readFileSync(join(ROOT, "rules", "update-rules.md"), "utf8")).split("\n\nLook for, in this order:")[0]}

Here you are not checking a whole passage. You are giving a first answer to one question the editors left for a person. The person will see your answer, your reason and your confidence, and rule. Be honest about doubt: a confident wrong answer costs more than an unsure one. Reply with the JSON asked for, nothing else.`);
const ask = (user: string) => askClaude({ bin: arg("bin", "claude")!, model: MODEL, effort: EFFORT, systemFile }, user);

let cost = 0, failed = 0;
await pool(todo, PAR, async (it) => {
  try {
    const r = await judgeJson(ask, promptFor(it, evidence(it)));
    cost += r.cost;
    const { answer, agrees } = readAnswer(it, r.json), confidence = confidenceOf(r.json);
    const a: PreAnswer = { kind: it.kind, item: it.id, answer, reason: String(r.json.reason ?? ""), rule: r.json.rule ? String(r.json.rule) : null, confidence, agrees, sure: confidence >= SURE, cost: r.cost, model: MODEL, at: now(), ...sigOf(it) };
    record(a);
    console.log(`  ${it.kind} ${it.id}: ${pileOf(a)} (${confidence.toFixed(2)})`);
  } catch (e) {
    failed++;
    console.log(`  ${it.kind} ${it.id}: FAILED ${(e as Error).message.slice(0, 200)}`);
  }
});

const piles: Record<string, number> = {};
for (const a of answers()) piles[`${a.kind} ${pileOf(a)}`] = (piles[`${a.kind} ${pileOf(a)}`] ?? 0) + 1;
console.log(`Cost $${cost.toFixed(2)} (subscription), ${failed} failed.`, piles);
