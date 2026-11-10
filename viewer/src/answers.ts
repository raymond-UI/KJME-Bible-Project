// Answers to escalated passages, kept pure so they can be tested without a browser: what is picked for each
// disputed span, how the verse reads with it, whether a passage is ready to save, and the lines Copy sends.
import type { DecisionItem } from "./model";
import type { Choice, PassageDecision, Question } from "./types";

/** One answer to one question: a listed choice, or wording typed in. */
export type Pick = { i: number } | { other: string };
/** Picks by batch, then by question index. Saved in the browser per run. */
export type Answers = Record<string, Record<number, Pick>>;
/** What the harness takes: `bun src/cli.ts resolve --answers`. */
export interface Answer { verse_id: string; kjv: string; wording: string | null; category?: string }

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The recommended choice, else keeping the KJV words. */
export const defaultPick = (q: Question): Pick => ({ i: Math.max(0, q.choices.findIndex((c) => c.recommended)) });

/** What is picked for a question: what the reader picked, else the choice the run took, else the recommendation. */
export function pickOf(answers: Answers, d: PassageDecision, qi: number): Pick {
  const q = d.questions[qi]!;
  return answers[d.batch]?.[qi] ?? (q.chosen >= 0 ? { i: q.chosen } : defaultPick(q));
}

const keepChoice = (q: Question) => q.choices.find((c) => c.wording === null) ?? q.choices[0]!;

/** The verse split around the span as the pick would have it. */
export function partsFor(q: Question, p: Pick): [string, string, string] {
  if ("i" in p) return q.choices[p.i]!.parts;
  const [a, kept, b] = keepChoice(q).parts;
  return [a, p.other.trim() || kept, b];
}

/** The pick as the harness's answer; null when typed wording is empty. Typed wording equal to the KJV keeps it. */
export function answerFor(q: Question, p: Pick): Answer | null {
  if ("i" in p) {
    const c: Choice = q.choices[p.i]!;
    return { verse_id: q.verse, kjv: c.kjv, wording: c.wording, ...(c.category ? { category: c.category } : {}) };
  }
  const w = p.other.trim();
  if (!w) return null;
  return { verse_id: q.verse, kjv: q.kjv, wording: norm(w) === norm(q.kjv) ? null : w };
}

/** Every question's answer, or null if any is not answered yet. */
export function answersFor(d: PassageDecision, answers: Answers): Answer[] | null {
  const out = d.questions.map((q, i) => answerFor(q, pickOf(answers, d, i)));
  return out.every(Boolean) ? (out as Answer[]) : null;
}

/** Open passages the reader has picked something for. */
export const answered = (decs: DecisionItem[], answers: Answers) =>
  decs.filter((x) => x.d.status !== "resolved" && x.d.questions.length && Object.keys(answers[x.d.batch] ?? {}).length);

/** "1:6 first estate → first state", or "1:11 keep error". */
function answerLine(q: Question, a: Answer | null): string {
  if (!a) return `${q.ref} ${q.kjv}: not answered`;
  return a.wording === null ? `${q.ref} keep "${a.kjv}"` : `${q.ref} "${a.kjv}" → "${a.wording}"`;
}

/** One passage's answers as a line for the message Copy sends. */
export function decisionLine(d: PassageDecision, answers: Answers): string {
  return `- ${d.passage}: ${d.questions.map((q, i) => answerLine(q, answerFor(q, pickOf(answers, d, i)))).join("; ")}`;
}
