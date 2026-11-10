// Answers to escalated passages, kept pure so they can be tested without a browser: what is picked for each
// disputed span, how the verse reads with it, whether a passage is ready to save, and the lines Copy sends.
import type { DecisionItem } from "./model";
import type { Choice, PassageDecision, Question } from "./types";

/** One answer to one question: a listed choice, or wording typed in. */
export type Pick = { i: number } | { other: string };
/**
 * A pick as saved: the choice's wording, not its position, so a re-export that reorders or rewrites the
 * choices cannot point an old pick at other words. A saved wording no choice still has is dropped.
 */
export type SavedPick = { wording: string | null } | { other: string };
/** Picks by batch, then by question ("verse|kjv words"). Saved in the browser per run. */
export type Answers = Record<string, Record<string, SavedPick>>;

/** The key a question's pick is saved under. */
export const questionKey = (q: Question) => `${q.verse}|${q.kjv}`;

/** The pick as saved. */
export const savedPick = (q: Question, p: Pick): SavedPick => ("i" in p ? { wording: q.choices[p.i]?.wording ?? null } : { other: p.other });

/** The reader's saved pick for a question, if it still matches one of its choices. */
export function storedPick(answers: Answers, batch: string, q: Question): Pick | null {
  const s = answers[batch]?.[questionKey(q)];
  if (!s || typeof s !== "object") return null;
  if ("other" in s) return typeof s.other === "string" ? { other: s.other } : null;
  const i = q.choices.findIndex((c) => c.wording === s.wording);
  return i >= 0 ? { i } : null;
}
/** What the harness takes: `bun src/cli.ts resolve --answers`. */
export interface Answer { verse_id: string; kjv: string; wording: string | null; category?: string }

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The recommended choice, else keeping the KJV words. */
export const defaultPick = (q: Question): Pick => ({ i: Math.max(0, q.choices.findIndex((c) => c.recommended)) });

/** What is picked for a question: what the reader picked, else the choice the run took, else the recommendation. */
export function pickOf(answers: Answers, d: PassageDecision, qi: number): Pick {
  const q = d.questions[qi]!;
  return storedPick(answers, d.batch, q) ?? (q.chosen >= 0 && q.chosen < q.choices.length ? { i: q.chosen } : defaultPick(q));
}

const keepChoice = (q: Question) => q.choices.find((c) => c.wording === null) ?? q.choices[0]!;

/** The verse split around the span as the pick would have it. */
export function partsFor(q: Question, p: Pick): [string, string, string] {
  if ("i" in p) return (q.choices[p.i] ?? keepChoice(q)).parts;
  const [a, kept, b] = keepChoice(q).parts;
  return [a, p.other.trim() || kept, b];
}

/** The pick as the harness's answer; null when typed wording is empty. Typed wording equal to the KJV keeps it. */
export function answerFor(q: Question, p: Pick): Answer | null {
  if ("i" in p) {
    const c: Choice | undefined = q.choices[p.i];
    if (!c) return null;
    return { verse_id: q.verse, kjv: c.kjv, wording: c.wording, ...(c.category ? { category: c.category } : {}) };
  }
  const w = p.other.trim();
  if (!w) return null;
  return { verse_id: q.verse, kjv: q.kjv, wording: norm(w) === norm(q.kjv) ? null : w };
}

/**
 * Every question's answer, or null if any is not answered yet. Only the reader's own picks count: the
 * recommendation is shown in the verse, but saving it unpicked would record the model's answer as the reader's (A1-16b).
 */
export function answersFor(d: PassageDecision, answers: Answers): Answer[] | null {
  const out = d.questions.map((q) => { const p = storedPick(answers, d.batch, q); return p && answerFor(q, p); });
  return out.every(Boolean) ? (out as Answer[]) : null;
}

/** Open passages the reader has picked something for. */
export const answered = (decs: DecisionItem[], answers: Answers) =>
  decs.filter((x) => x.d.status !== "resolved" && x.d.questions.some((q) => storedPick(answers, x.d.batch, q)));

/** "1:6 first estate → first state", or "1:11 keep error". */
function answerLine(q: Question, a: Answer | null): string {
  if (!a) return `${q.ref} ${q.kjv}: not answered`;
  return a.wording === null ? `${q.ref} keep "${a.kjv}"` : `${q.ref} "${a.kjv}" → "${a.wording}"`;
}

/** One passage's answers as a line for the message Copy sends. */
export function decisionLine(d: PassageDecision, answers: Answers): string {
  return `- ${d.passage}: ${d.questions.map((q, i) => answerLine(q, answerFor(q, pickOf(answers, d, i)))).join("; ")}`;
}
