// Translator doubts on kept words (wave 1 judge review, option c). A doubt never holds a batch. Each one is settled
// by a ruled KEEP entry, joins an open question on the same word, opens one when something backs it, or is noted;
// a word noted three times opens a question too. A person answers each question once, for every verse it lists.
import { existsSync } from "node:fs";
import type { Candidate } from "./checks.js";
import type { Glossary, GlossaryEntry } from "./glossary.js";
import { tokenize } from "./text.js";
import { holdLock, now, readJson, writeJson } from "./util.js";

export interface Doubt { verse_id: string; kjv: string; question?: string }
export type Verdict = "settled" | "attached" | "opened" | "noted";
export interface Triaged { doubt: Doubt; key: string; verdict: Verdict; backing: string[]; question_id?: string }

export interface QVerse { run: string; batch_id: string; verse_id: string; question?: string; backing: string[]; at: string }
export interface Question { id: string; key: string; status: "open" | "answered"; opened: QVerse | null; verses: QVerse[]; noted: QVerse[] }

/** What the batch offers as backing: the other translators' texts and doubts, and the final reviews' notes. */
export interface Evidence { others: Candidate[]; reviewNotes: string[] }

/** The doubted words, as one key across verses and books: lower case, single-spaced. */
const doubtKey = (kjv: string) => tokenize(kjv).map((t) => t.norm).join(" ");
const hasWords = (text: string, key: string) => (" " + doubtKey(text) + " ").includes(" " + key + " ");
const NOTES_TO_OPEN = 3;

/** A person's KEEP entry for these words. */
function ruledKeep(g: Glossary, key: string): GlossaryEntry | undefined {
  return g.entries.find((e) => e.update === "KEEP" && e.status === "ratified" && !!e.ratified_by && g.formsOf(e).some((f) => doubtKey(f) === key));
}

/** Why the doubt is more than one translator's hunch; empty when nothing backs it. */
function backing(d: Doubt, key: string, ev: Evidence, g: Glossary): string[] {
  const out: string[] = [];
  const changed = ev.others.filter((c) => c.verses.some((v) => v.id === d.verse_id && v.changes.some((ch) => !ch.auto && hasWords(ch.kjv.text, key))));
  if (changed.length) out.push(`changed by ${changed.map((c) => c.author).join(", ")}`);
  const doubted = ev.others.filter((c) => (c.doubts ?? []).some((x: Doubt) => x.verse_id === d.verse_id && doubtKey(x.kjv ?? "") === key));
  if (doubted.length) out.push(`also doubted by ${doubted.map((c) => c.author).join(", ")}`);
  if (ev.reviewNotes.some((n) => hasWords(n, key))) out.push("a reviewer objected");
  const entry = g.entries.find((e) => e.status !== "rejected" && e.update !== "KEEP" && g.formsOf(e).some((f) => doubtKey(f) === key));
  if (entry) out.push(`glossary ${entry.id} changes it`);
  return out;
}

/** The shared question list, one file for every main run, like the shared glossary. */
export class Questions {
  questions: Record<string, Question> = {};
  constructor(private path: string) {
    if (existsSync(path)) this.questions = readJson<{ questions: Record<string, Question> }>(path).questions;
  }
  save(): void {
    holdLock(this.path);
    writeJson(this.path, { saved_at: now(), questions: this.questions });
  }
  open(key: string): Question | undefined {
    const q = this.questions[key];
    return q?.status === "open" ? q : undefined;
  }
  /** Add a verse to the question on these words, making the question if there is none. */
  record(key: string, v: QVerse, as: "opened" | "attached" | "noted"): Question {
    const q = this.questions[key] ??= { id: `Q-${key.replace(/\W+/g, "-")}`, key, status: "open", opened: null, verses: [], noted: [] };
    if (as === "noted") q.noted.push(v);
    else q.verses.push(v);
    // A question opened by repeated notes asks about the noted verses too.
    if (as === "opened") { q.opened = v; q.verses.unshift(...q.noted.splice(0)); }
    return q;
  }
}

/** One doubt's verdict, and its record in the question list. */
function triageOne(d: Doubt, ev: Evidence, g: Glossary, qs: Questions, where: { run: string; batch_id: string }): Triaged {
  const key = doubtKey(d.kjv);
  if (ruledKeep(g, key)) return { doubt: d, key, verdict: "settled", backing: [] };
  const b = backing(d, key, ev, g);
  const v: QVerse = { ...where, verse_id: d.verse_id, question: d.question, backing: b, at: now() };
  if (qs.open(key)?.opened) return { doubt: d, key, verdict: "attached", backing: b, question_id: qs.record(key, v, "attached").id };
  const noted = (qs.questions[key]?.noted.length ?? 0) + 1;
  const verdict: Verdict = b.length || noted >= NOTES_TO_OPEN ? "opened" : "noted";
  const q = qs.record(key, v, verdict === "opened" ? "opened" : "noted");
  return { doubt: d, key, verdict, backing: b, question_id: verdict === "opened" ? q.id : undefined };
}

/** Doubts on words the accepted text still has, once each. */
export function keptDoubts(doubts: unknown[], verses: { id: string; text: string }[]): Doubt[] {
  const text = new Map(verses.map((v) => [v.id, v.text]));
  const seen = new Set<string>();
  return doubts.filter((x): x is Doubt => {
    const d = x as Doubt;
    if (!d?.verse_id || !d?.kjv?.trim()) return false;
    const k = `${d.verse_id}|${doubtKey(d.kjv)}`;
    if (seen.has(k) || !hasWords(text.get(d.verse_id) ?? "", doubtKey(d.kjv))) return false;
    seen.add(k);
    return true;
  });
}

export function triageDoubts(doubts: Doubt[], ev: Evidence, g: Glossary, qs: Questions, where: { run: string; batch_id: string }): Triaged[] {
  const out = doubts.map((d) => triageOne(d, ev, g, qs, where));
  if (out.length) qs.save();
  return out;
}
