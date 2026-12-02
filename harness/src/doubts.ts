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
export interface Question {
  id: string; key: string; status: "open" | "answered"; opened: QVerse | null; verses: QVerse[]; noted: QVerse[];
  /** A person's answer, per verse: null keeps the word. */
  answer?: { verses: { verse_id: string; kjv: string; wording: string | null }[]; by: string; at: string };
}

/** What the batch offers as backing: the other translators' texts and doubts, and the final reviews' notes. */
export interface Evidence { others: Candidate[]; reviewNotes: string[] }

/** The doubted words exactly: lower case, single-spaced. */
const doubtKey = (kjv: string) => tokenize(kjv).map((t) => t.norm).join(" ");
const hasWords = (text: string, key: string) => (" " + doubtKey(text) + " ").includes(" " + key + " ");

const POSSESSIVE = new Set(["my", "thy", "thine", "his", "her", "its", "our", "your", "their"]);
const LEADING = new Set(["a", "an", "the", "and", "i", "he", "she", "we", "they", "ye", "you", "thou", ...POSSESSIVE]);
/** A plural noun or third-person verb, back to its root: asses to ass, enemies to enemy, kinds to kind. */
function root(w: string): string {
  if (w.length <= 3 || !/^[a-z]+$/.test(w)) return w;
  if (w.endsWith("sses") || /(ch|sh|x)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}
/** Word roots only, punctuation dropped; possessives read as "one's" so "his kind" and "their kinds" meet. */
const roots = (text: string) => tokenize(text).filter((t) => t.word).map((t) => (POSSESSIVE.has(t.norm) ? "one's" : root(t.norm)));
/** The doubted words as one question key across verses and books: their roots, without a leading article, conjunction, pronoun or possessive. */
export function questionKey(kjv: string): string {
  const raw = tokenize(kjv).filter((t) => t.word).map((t) => t.norm);
  let i = 0;
  while (i < raw.length - 1 && LEADING.has(raw[i]!)) i++;
  return roots(kjv).slice(i).join(" ");
}
/** The text has these words, in any of their root forms. */
const hasRoots = (text: string, key: string) => (" " + roots(text).join(" ") + " ").includes(" " + key + " ");
const NOTES_TO_OPEN = 3;

/** A person's KEEP entry for these words. */
function ruledKeep(g: Glossary, key: string): GlossaryEntry | undefined {
  return g.entries.find((e) => e.update === "KEEP" && e.status === "ratified" && !!e.ratified_by && g.formsOf(e).some((f) => questionKey(f) === key));
}

/** Why the doubt is more than one translator's hunch; empty when nothing backs it. */
function backing(d: Doubt, key: string, ev: Evidence, g: Glossary): string[] {
  const out: string[] = [];
  const changed = ev.others.filter((c) => c.verses.some((v) => v.id === d.verse_id && v.changes.some((ch) => !ch.auto && hasRoots(ch.kjv.text, key))));
  if (changed.length) out.push(`changed by ${changed.map((c) => c.author).join(", ")}`);
  const doubted = ev.others.filter((c) => (c.doubts ?? []).some((x: Doubt) => x.verse_id === d.verse_id && questionKey(x.kjv ?? "") === key));
  if (doubted.length) out.push(`also doubted by ${doubted.map((c) => c.author).join(", ")}`);
  if (ev.reviewNotes.some((n) => hasRoots(n, key))) out.push("a reviewer objected");
  const entry = g.entries.find((e) => e.status !== "rejected" && e.update !== "KEEP" && g.formsOf(e).some((f) => questionKey(f) === key));
  if (entry) out.push(`glossary ${entry.id} changes it`);
  return out;
}

const blank = (key: string, status: Question["status"]): Question => ({ id: `Q-${key.replace(/\W+/g, "-")}`, key, status, opened: null, verses: [], noted: [] });
const byAt = (a: QVerse, b: QVerse) => a.at.localeCompare(b.at);
function mergeInto(m: Question, q: Question): Question {
  if (q.status === "open") m.status = "open";
  m.verses.push(...q.verses);
  m.noted.push(...q.noted);
  if (q.opened && (!m.opened || byAt(q.opened, m.opened) < 0)) m.opened = q.opened;
  return m;
}
/** A merged question asks about its noted verses once any part was opened, or once its notes reach the limit. */
function settleMerged(m: Question): void {
  m.noted.sort(byAt);
  if (!m.opened && m.noted.length >= NOTES_TO_OPEN) m.opened = m.noted[NOTES_TO_OPEN - 1]!;
  if (m.opened) m.verses.push(...m.noted.splice(0));
  m.verses.sort(byAt);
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
  /** Merge questions whose words share a root key (after the key rule changes); returns old id to new id. */
  rekey(): Map<string, string> {
    const ids = new Map<string, string>();
    const out: Record<string, Question> = {};
    for (const q of Object.values(this.questions)) {
      const key = questionKey(q.key);
      out[key] = mergeInto(out[key] ?? blank(key, "answered"), q);
      ids.set(q.id, out[key].id);
    }
    Object.values(out).forEach(settleMerged);
    this.questions = out;
    return ids;
  }
  /** Record a person's answer; the question is closed, and the glossary ruling settles later doubts on the word. */
  answer(id: string, verses: { verse_id: string; kjv: string; wording: string | null }[], by: string): void {
    const q = Object.values(this.questions).find((x) => x.id === id);
    if (!q) return;
    q.status = "answered";
    q.answer = { verses, by, at: now() };
    this.save();
  }
  /** Add a verse to the question on these words, making the question if there is none. */
  record(key: string, v: QVerse, as: "opened" | "attached" | "noted"): Question {
    const q = this.questions[key] ??= blank(key, "open");
    if (as === "noted") q.noted.push(v);
    else q.verses.push(v);
    // A question opened by repeated notes asks about the noted verses too.
    if (as === "opened") { q.opened = v; q.verses.unshift(...q.noted.splice(0)); }
    return q;
  }
}

/** One doubt's verdict, and its record in the question list. */
function triageOne(d: Doubt, ev: Evidence, g: Glossary, qs: Questions, where: { run: string; batch_id: string }): Triaged {
  const key = questionKey(d.kjv);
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
