// Cards for the review team. A book's open held passages and doubted words become cards the team site hands to
// helpers; the judge's answer rides along for the site's decision rule but is never shown. Cards Raymond already
// ruled become practice. A decided card comes back as the same answers the viewer would save, with the helpers
// who decided it as `by`. Pure: the sync script does the network and the saving.

import type { Card, Decided, Spot } from "../../team/src/types.js";
import type { Wording } from "../../team/src/rule.js";

export type { Decided };
type Parts = [string, string, string];

interface Choice { kjv: string; wording: Wording; category?: string; recommended: boolean; parts: Parts }
interface Question { verse: string; ref: string; kjv: string; choices: Choice[]; chosen: number }
interface Judged<A> { answer: A; reason: string }
interface Passage {
  batch: string; status: string; bulk?: boolean; passage: string; question: string; context: string;
  questions: Question[]; settled: { from: string; to: string; verse: string }[];
  judge?: Judged<{ verse_id: string; kjv: string; choice: number | null; wording: Wording }[]> | null;
}
interface WordVerse { verse: string; ref: string; kjv: string; question: string; status: string; parts: Parts }
interface Word {
  id: string; status: string; bulk?: boolean; forms: string[]; verses: WordVerse[];
  answer: { kjv: string; wording: Wording }[] | null;
  judge?: Judged<{ verse_id: string; kjv: string; wording: Wording }[]> | null;
}
/** The part of a book's viewer data cards are built from. */
export interface BookData { run: { id: string }; decisions: Passage[]; words?: Word[] }

/** One spot as the helper screen shows it: the verse split around the words, and the wordings to choose from. */
/** An option carries the verse as it would read with it, since a choice may change only part of the words. */
interface SpotView { key: string; ref: string; kjv: string; parts: Parts; options: { wording: Wording; label: string; parts: Parts }[] }
interface PassageView { title: string; question: string; context: string; spots: SpotView[]; settled: { from: string; to: string; ref: string }[] }
interface WordView { title: string; question: string; spots: SpotView[] }

const keyOf = (verse: string, kjv: string) => `${verse}|${kjv}`;
/** Reading order within a book: chapter and verse of the first verse. */
const seqOf = (verse: string) => { const [, c = "0", v = "0"] = verse.split("."); return Number(c) * 1000 + Number(v); };
const chapterVerse = (verse: string) => verse.split(".").slice(1).join(":");

/** A translator's question with the bookkeeping taken out: who doubted it and which glossary ids are involved. */
export function plainQuestion(q: string): string {
  return q
    .replace(/\s*\((?:also doubted|changed by|a reviewer|glossary|translator)[^)]*\)\s*$/i, "")
    .replace(/,?\s*(?:given|since) (?:that )?g-[\w-]+[^?,.]*/g, "")
    .replace(/\s*\(?g-[\w-]+\)?/g, "")
    .replace(/\s+([?.,])/g, "$1")
    .trim();
}

const CHANGE_WORD = /(?:become|change(?:d)? (?:it )?to|replaced? (?:it )?with|such as|reordered to|updated? to|read|or|to)\s*$/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const matchCase = (w: string, like: string) => (/^[A-Z]/.test(like) ? w[0]!.toUpperCase() + w.slice(1) : w);

/** Where a quoted phrase sits in the verse's words, preferring a place that touches the doubted words. */
function find(verse: string[], phrase: string[], span: [number, number]): number {
  const at: number[] = [];
  for (let i = 0; i + phrase.length <= verse.length; i++) if (phrase.every((w, j) => bare(w) === bare(verse[i + j]!))) at.push(i);
  return at.find((i) => i < span[1] && i + phrase.length > span[0]) ?? -1;
}

interface Old { at: number; words: string[] }
interface Spanned { verse: string[]; kjv: string[]; span: [number, number] }

/** The quoted phrases in a question, minus glossary ids. */
const quotesIn = (question: string) => [...question.matchAll(/'([^']+)'|‘([^’]+)’/g)]
  .map((m) => ({ text: (m[1] ?? m[2])!, at: m.index! }))
  .filter((q) => words(q.text).length && !q.text.startsWith("g-"));

/** How many words two phrases share at the start, then at the end of what is left. */
function sharedEnds(a: string[], b: string[]): [number, number] {
  let s = 0, e = 0;
  while (s < a.length && s < b.length && bare(a[s]!) === bare(b[s]!)) s++;
  while (e < a.length - s && e < b.length - s && bare(a[a.length - 1 - e]!) === bare(b[b.length - 1 - e]!)) e++;
  return [s, e];
}

/** The doubted words with `old` replaced by `next`, or null when that would reach outside them or repeat a word. */
function replaced(v: Spanned, old: Old, next: string[]): string[] | null {
  // New words that repeat doubted words outside the old ones rephrase the whole phrase, not just the old words.
  const outside = v.kjv.filter((_, j) => j + v.span[0] < old.at || j + v.span[0] >= old.at + old.words.length).map(bare);
  const o = next.some((x) => outside.includes(bare(x))) ? { at: v.span[0], words: v.kjv } : old;
  const [a, b] = sharedEnds(o.words, next);
  const from = o.at + a, to = o.at + o.words.length - b, mid = next.slice(a, next.length - b);
  if (from < v.span[0] || to > v.span[1] || (from === to && !mid.length)) return null;
  const result = [...v.kjv.slice(0, from - v.span[0]), ...mid, ...v.kjv.slice(to - v.span[0])];
  if (from === v.span[0] && result.length) result[0] = matchCase(result[0]!, v.kjv[0]!);
  return result.some((x, j) => j > 0 && bare(x) === bare(result[j - 1]!)) ? null : result;
}

/**
 * Wordings a translator's question puts forward, as full replacements of the doubted words: "should 'in' become
 * 'by'" for "bless themselves in him" gives "bless themselves by him". Quoted words found in the verse are the old
 * ones; quoted words after "become", "change to", "such as" and the like are the new ones. A suggestion that would
 * change words outside the doubted ones is dropped, since the answer can only replace those.
 */
export function suggested(question: string, parts: Parts): string[] {
  const pre = words(parts[0]).length, kjv = words(parts[1]);
  const v: Spanned = { verse: words(parts.join(" ")), kjv, span: [pre, pre + kjv.length] };
  const out = new Map<string, string>();
  let old: Old = { at: pre, words: kjv };
  for (const q of quotesIn(question)) {
    const w = words(q.text), i = find(v.verse, w, v.span);
    // A quote already in the verse names the old words; the whole doubted phrase doesn't override a narrower one.
    if (i >= 0) { if (!(i === pre && w.length === kjv.length && old.words.length < kjv.length)) old = { at: i, words: w }; continue; }
    if (!CHANGE_WORD.test(question.slice(Math.max(0, q.at - 24), q.at))) continue;
    const text = replaced(v, old, w)?.join(" ");
    if (text && bare(text) !== bare(parts[1])) out.set(text.toLowerCase(), out.get(text.toLowerCase()) ?? text);
  }
  return [...out.values()].slice(0, 3);
}

/** A spot with the judge's answer, when it gave one. */
const spotOf = (key: string, judge: Map<string, Wording>): Spot => (judge.has(key) ? { key, judge: judge.get(key)! } : { key });

const keepOption = (parts: Parts) => ({ wording: null, label: parts[1], parts });

function passageSpots(d: Passage): SpotView[] {
  return d.questions.map((q) => {
    const keep = keepParts(q)!;
    const options = [{ ...keepOption(keep), label: q.kjv }, ...q.choices.filter((c) => c.wording !== null).map((c) => ({ wording: c.wording, label: c.wording!, parts: c.parts }))];
    return { key: keyOf(q.verse, q.kjv), ref: q.ref, kjv: q.kjv, parts: keep, options };
  });
}

/** The judge's wording for each of a passage's spots. */
function passageJudge(d: Passage): Map<string, Wording> {
  const out = new Map<string, Wording>();
  for (const a of d.judge?.answer ?? []) {
    const q = d.questions.find((x) => x.verse === a.verse_id && x.kjv === a.kjv);
    if (q) out.set(keyOf(q.verse, q.kjv), a.choice !== null ? (q.choices[a.choice]?.wording ?? null) : a.wording);
  }
  return out;
}

function passageCard(book: string, run: string, d: Passage): Card {
  const judge = passageJudge(d);
  const view: PassageView = {
    title: d.passage, question: d.question, context: d.context, spots: passageSpots(d),
    settled: d.settled.map((s) => ({ from: s.from, to: s.to, ref: chapterVerse(s.verse) })),
  };
  return {
    id: `P:${d.batch}`, book, run, kind: "passage", seq: seqOf(d.questions[0]?.verse ?? ""), view,
    spots: d.questions.map((q) => spotOf(keyOf(q.verse, q.kjv), judge)),
  };
}

/** A word's card; the word has at least one verse. */
function wordCard(book: string, run: string, w: Word): Card {
  const first = w.verses[0]!;
  const judge = new Map((w.judge?.answer ?? []).map((a) => [keyOf(a.verse_id, a.kjv), a.wording]));
  const spots: SpotView[] = w.verses.map((v) => {
    const keep: Parts = [v.parts[0], v.kjv, v.parts[2]], option = (s: string) => ({ wording: s, label: s, parts: [v.parts[0], s, v.parts[2]] as Parts });
    // A ruled word's verse already reads with the ruling, so the KJV words are put back and the ruling is offered.
    const applied = !v.parts[1] || v.parts[1].toLowerCase() === v.kjv.toLowerCase() ? [] : [v.parts[1]];
    const offered = [...applied, ...suggested(v.question, keep).filter((s) => !applied.some((a) => a.toLowerCase() === s.toLowerCase()))];
    return { key: keyOf(v.verse, v.kjv), ref: v.ref, kjv: v.kjv, parts: applied.length ? keep : v.parts, options: [keepOption(applied.length ? keep : v.parts), ...offered.map(option)] };
  });
  return {
    id: `W:${w.id}`, book, run, kind: "word", seq: seqOf(first.verse),
    view: { title: w.forms[0] ?? first.kjv, question: plainQuestion(first.question), spots } satisfies WordView,
    spots: w.verses.map((v) => spotOf(keyOf(v.verse, v.kjv), judge)),
  };
}

/** A card Raymond ruled, as practice: each spot carries his ruling, and the note the judge's reason if it agreed. */
function practiceOf(card: Card, ruled: Map<string, Wording>, reason: string | undefined): Card | null {
  if (card.spots.some((s) => !ruled.has(s.key))) return null;
  const agreed = card.spots.every((s) => s.judge !== undefined && (s.judge ?? "").toLowerCase() === (ruled.get(s.key) ?? "").toLowerCase());
  return {
    ...card, id: `${card.id}#practice`, practice: true,
    spots: card.spots.map((s) => ({ key: s.key, ruled: ruled.get(s.key)! })),
    ...(agreed && reason ? { note: reason } : {}),
  };
}

/** The keep choice's verse split, empty in the middle when the held text no longer has the KJV words. */
const keepParts = (q: Question) => (q.choices.find((c) => c.wording === null) ?? q.choices[0])?.parts;

/**
 * Whether helpers can be asked about a passage. Not one held for something other than its words (a merge's new
 * wording, say), nor one whose held text no longer has the KJV words, since no answer to it could be saved.
 */
const askable = (d: Passage) => d.questions.length > 0 && d.questions.every((q) => !!keepParts(q)?.[1]);

/** Raymond's ruling for each spot of a word he answered. */
function wordRulings(w: Word): Map<string, Wording> {
  const out = new Map<string, Wording>();
  for (const v of w.verses) {
    const a = w.answer?.find((x) => x.kjv.toLowerCase() === v.kjv.toLowerCase());
    if (a) out.set(keyOf(v.verse, v.kjv), a.wording);
  }
  return out;
}

function passageCards(book: string, run: string, d: Passage): Card[] {
  if (!askable(d)) return [];
  const card = passageCard(book, run, d);
  if (d.status === "open") return [card];
  // Confirmed in bulk with the judge's answer, not ruled one by one: not a ruling to show helpers.
  if (d.bulk) return [];
  const ruled = new Map(d.questions.filter((q) => q.chosen >= 0).map((q) => [keyOf(q.verse, q.kjv), q.choices[q.chosen]!.wording]));
  return [practiceOf(card, ruled, d.judge?.reason)].filter((c): c is Card => !!c);
}

function wordCards(book: string, run: string, w: Word): Card[] {
  if (!w.verses.length) return [];
  const card = wordCard(book, run, w);
  if (w.status === "open") return [card];
  return w.answer && !w.bulk ? [practiceOf(card, wordRulings(w), w.judge?.reason)].filter((c): c is Card => !!c) : [];
}

/**
 * Every card for one book (by its code, e.g. JER): its open passages and words that ask about wording, and
 * practice from what Raymond already ruled.
 */
export function teamCards(data: BookData, book: string): Card[] {
  return [
    ...data.decisions.flatMap((d) => passageCards(book, data.run.id, d)),
    ...(data.words ?? []).flatMap((w) => wordCards(book, data.run.id, w)),
  ];
}

/** Who decided a card, as the ruling records it. */
export const decidedBy = (d: Decided): string => `team: ${[...new Set(d.spots.flatMap((s) => s.by))].join(", ") || "judge"}`;

/**
 * The harness command that saves a decided card, the same one the viewer runs: `resolve` for a passage,
 * `answer-question` for a word. A wording that matches a listed passage choice is saved as that choice.
 */
export function applyArgs(d: Decided, data: BookData): string[] {
  const split = (key: string) => { const i = key.indexOf("|"); return { verse_id: key.slice(0, i), kjv: key.slice(i + 1) }; };
  if (d.kind === "word") {
    const answers = d.spots.map((s) => ({ ...split(s.key), wording: s.wording }));
    return ["answer-question", "--run", d.run, "--question", d.id.slice(2), "--answers", JSON.stringify(answers), "--by", decidedBy(d)];
  }
  const batch = d.id.slice(2), passage = data.decisions.find((x) => x.batch === batch);
  const answers = d.spots.map((s) => {
    const at = split(s.key);
    const q = passage?.questions.find((x) => x.verse === at.verse_id && x.kjv === at.kjv);
    // A listed choice is saved as the viewer saves it: under its own words, which may be part of the span.
    const c = s.wording === null ? undefined : q?.choices.find((x) => x.wording?.toLowerCase() === s.wording!.toLowerCase());
    return c ? { verse_id: at.verse_id, kjv: c.kjv, wording: c.wording, ...(c.category ? { category: c.category } : {}) } : { ...at, wording: s.wording };
  });
  return ["resolve", "--run", d.run, "--batch", batch, "--answers", JSON.stringify(answers), "--by", decidedBy(d)];
}

/**
 * How saving a decided card went: saved, already ruled by Raymond (his ruling stands), no longer fits the text (it
 * goes to him), or failed for some other reason (a busy file, a crash), so it stays decided and is tried again.
 */
export type Saved = "saved" | "ruled" | "failed" | "retry";
/** The harness's errors for wording that can't be set into the text, as the checks and `applyAnswers` word them. */
const NO_FIT = /is not in the provisional text|is not in this passage|no answer for|has no provisional text|^Error: [0-9A-Z]{3}\.\d+\.\d+ [\w-]+: /m;
export const savedAs = (ok: boolean, out: string): Saved =>
  ok ? "saved" : /no open escalation/i.test(out) ? "ruled" : NO_FIT.test(out) ? "failed" : "retry";

/** The error line from a harness command's output. */
export const firstError = (out: string): string => out.split("\n").find((l) => l.startsWith("Error")) ?? out.split("\n")[0] ?? "";

/** A book's draft text as the review site's read mode shows it: each chapter's verses as [verse number, text]. */
export interface BookText { ch: number; verses: [number, string][] }
interface TextVerse { ch: number; v: number; runs: { read: { t: string }[] } }

export function bookText(data: { verses?: TextVerse[] }): BookText[] {
  const out = new Map<number, BookText>();
  for (const v of data.verses ?? []) {
    const ch = out.get(v.ch) ?? { ch: v.ch, verses: [] };
    ch.verses.push([v.v, v.runs.read.map((r) => r.t).join("")]);
    out.set(v.ch, ch);
  }
  return [...out.values()].sort((a, b) => a.ch - b.ch);
}
