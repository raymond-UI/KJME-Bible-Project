#!/usr/bin/env bun
// Re-key the shared question list after the question-key rule changes (forms of one word now share a question:
// "ass" and "asses", "a stranger" and "stranger"). Merges the questions and points each run's doubt_question
// escalations at the merged ids. Back up the files first; this rewrites them in place.
//
//   bun scripts/rekey-questions.ts --questions runs/main-questions.json runs/main-GEN [runs/main-EXO ...]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Questions } from "../src/doubts.js";

const argv = process.argv.slice(2);
const qi = argv.indexOf("--questions");
if (qi < 0 || !argv[qi + 1]) throw new Error("usage: --questions <file> <run dir>...");
const path = argv[qi + 1]!;
const runs = argv.filter((_, i) => i !== qi && i !== qi + 1);

const qs = new Questions(path);
const before = Object.keys(qs.questions).length;
const ids = qs.rekey();
qs.save();
console.log(`questions: ${before} -> ${Object.keys(qs.questions).length}`);

for (const run of runs) {
  const file = join(run, "record", "escalations.jsonl");
  if (!existsSync(file)) continue;
  let moved = 0;
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => {
    const e = JSON.parse(l);
    const to = e.question_id && ids.get(e.question_id);
    if (to && to !== e.question_id) { e.question_id = to; moved++; }
    return JSON.stringify(e);
  });
  writeFileSync(file, lines.join("\n") + "\n");
  console.log(`${run}: ${moved} escalations re-pointed`);
}
