// Answers to doubted words, kept pure so they can be tested without a browser. A word is asked once for every
// verse it is in: the reader keeps it or changes it everywhere, or answers a verse that uses it in another sense.
import type { Answer } from "./answers";
import type { WordQuestion, WordVerse } from "./types";

/** The reader's answer per verse: null keeps the word, a string changes it. Missing means not answered. */
export type WordPicks = Record<string, string | null>;

const formOf = (v: WordVerse) => v.kjv.toLowerCase();
/** The key a verse's pick is kept under: the verse and the form of the word in it. */
export const pickKey = (verse: string, kjv: string) => `${verse}|${kjv.toLowerCase()}`;
export const verseKey = (v: WordVerse) => pickKey(v.verse, v.kjv);

/** Every verse kept. */
export const keepAll = (w: WordQuestion): WordPicks => Object.fromEntries(w.verses.map((v) => [verseKey(v), null]));

/** Every verse of each form changed to that form's wording; a form left blank is not answered. */
export function changeAll(w: WordQuestion, byForm: Record<string, string>): WordPicks {
  const out: WordPicks = {};
  for (const v of w.verses) { const t = byForm[formOf(v)]?.trim(); if (t) out[verseKey(v)] = t; }
  return out;
}

/** What the harness takes, or null until every verse is answered. A wording equal to the word keeps it. */
export function wordAnswers(w: WordQuestion, picks: WordPicks): Answer[] | null {
  const out: Answer[] = [];
  for (const v of w.verses) {
    const p = picks[verseKey(v)];
    if (p === undefined || p === "") return null;
    out.push({ verse_id: v.verse, kjv: v.kjv, wording: p === null || p.trim().toLowerCase() === formOf(v) ? null : p.trim() });
  }
  return out;
}

/** How the verse reads with the pick: the word, or its replacement. */
export function wordParts(v: WordVerse, p: string | null | undefined): [string, string, string] {
  const [a, kept, b] = v.parts;
  return [a, p ? p : kept, b];
}

/** Whether the answers rule the word the same way everywhere (one edition-wide ruling per form). */
export function uniform(answers: Answer[]): boolean {
  const seen = new Map<string, string | null>();
  for (const a of answers) {
    const f = a.kjv.toLowerCase();
    if (seen.has(f) && seen.get(f) !== a.wording) return false;
    seen.set(f, a.wording);
  }
  return true;
}

/** "ass: keep" or "asses → donkeys (2 verses)" lines for the message Copy sends. */
export function wordLine(w: WordQuestion, answers: Answer[]): string {
  return `- ${w.key}: ${answers.map((a) => `${a.verse_id} ${a.wording === null ? `keep "${a.kjv}"` : `"${a.kjv}" → "${a.wording}"`}`).join("; ")}`;
}
