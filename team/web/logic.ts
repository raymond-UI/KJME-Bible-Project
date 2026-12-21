// What the helper screen works out from a card, kept apart from the page so it can be tested on its own.
import { norm, type Value, type Wording } from "../src/rule";
import type { SpotAnswer } from "../src/types";

export type Parts = [string, string, string];
export interface Option { wording: Wording; label: string; parts: Parts }
/** One spot as the harness sends it: the verse split around the KJV words, and the wordings to choose from. */
export interface SpotView { key: string; ref: string; kjv: string; parts: Parts; options: Option[] }
export interface CardView {
  title: string; question: string; context?: string; spots: SpotView[];
  settled?: { from: string; to: string; ref: string }[];
}

/** A helper's pick for one spot: a listed wording, their own words, or not sure. */
export type Pick = { w: Wording } | { own: string } | { unsure: true };

/** A stretch of verse text; `spot` marks the KJV words of that spot. */
export interface Run { text: string; spot?: number }
export interface VerseView { ref: string; runs: Run[]; spots: number[] }

const verseOf = (key: string) => key.slice(0, key.indexOf("|"));

/**
 * The card's verses in order, each with its spots marked in place. Spots in one verse share its text, so the verse is
 * shown once; if their texts differ or the spans overlap, each spot gets its own copy of the verse.
 */
export function verses(spots: SpotView[]): VerseView[] {
  const groups: number[][] = [];
  spots.forEach((s, i) => {
    const g = groups.find((x) => verseOf(spots[x[0]!]!.key) === verseOf(s.key));
    if (g) g.push(i); else groups.push([i]);
  });
  return groups.flatMap((g) => joined(spots, g) ?? g.map((i) => single(spots[i]!, i)));
}

function single(s: SpotView, i: number): VerseView {
  return { ref: s.ref, spots: [i], runs: [{ text: s.parts[0] }, { text: s.parts[1], spot: i }, { text: s.parts[2] }].filter((r) => r.text || r.spot !== undefined) };
}

function joined(spots: SpotView[], g: number[]): VerseView | null {
  if (g.length === 1) return null;
  const text = spots[g[0]!]!.parts.join("");
  if (g.some((i) => spots[i]!.parts.join("") !== text)) return null;
  const spans = g.map((i) => ({ i, from: spots[i]!.parts[0].length, to: spots[i]!.parts[0].length + spots[i]!.parts[1].length })).sort((a, b) => a.from - b.from);
  if (spans.some((s, n) => n > 0 && s.from < spans[n - 1]!.to)) return null;
  return { ref: spots[g[0]!]!.ref, spots: spans.map((s) => s.i), runs: runsOver(text, spans) };
}

/** Text cut around marked spans (sorted, not overlapping): plain stretches between the marked ones. */
export function runsOver(text: string, spans: { from: number; to: number; i: number }[]): Run[] {
  const runs: Run[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.from > at) runs.push({ text: text.slice(at, s.from) });
    runs.push({ text: text.slice(s.from, s.to), spot: s.i });
    at = s.to;
  }
  if (at < text.length) runs.push({ text: text.slice(at) });
  return runs;
}

/** What a spot should read with this pick: the KJV words, or the KJV struck through and the new words. */
export function shown(s: SpotView, p: Pick | undefined): { keep: string } | { was: string; now: string } {
  if (!p || "unsure" in p) return { keep: s.parts[1] };
  const now = "own" in p ? p.own.trim() : p.w;
  return now === null || !now ? { keep: s.parts[1] } : { was: s.parts[1], now };
}

/** What a spot's pick still lacks, if anything. */
function lack(s: SpotView, p: Pick | undefined, many: boolean): string | null {
  if (!p) return many ? `Answer “${s.kjv}” too.` : "Pick an answer.";
  return "own" in p && !p.own.trim() ? `Write your wording for “${s.kjv}”.` : null;
}

const valueOf = (p: Pick): Value => ("unsure" in p ? p : { w: "own" in p ? p.own.trim() : p.w });

/** The answers to send, or what is still missing. */
export function answersOf(spots: SpotView[], picks: (Pick | undefined)[], reason: string): SpotAnswer[] | { missing: string } {
  for (const [i, s] of spots.entries()) {
    const missing = lack(s, picks[i], spots.length > 1);
    if (missing) return { missing };
  }
  const why = reason.trim() ? { reason: reason.trim() } : {};
  return spots.map((s, i) => ({ key: s.key, value: valueOf(picks[i]!), ...why }));
}

/** Choosing "write my own" again keeps what was already typed. */
export const keepTyped = (next: Pick | undefined, cur: Pick | undefined): Pick | undefined => (next && "own" in next && cur && "own" in cur ? cur : next);

/** Raymond's ruling on a hard card from his picks: each spot's wording, or keep where none was picked. */
export const ruling = (spots: SpotView[], picks: Record<string, Pick>): { key: string; w: Wording }[] =>
  spots.map((s) => ({ key: s.key, w: wordOfPick(picks[s.key]) }));
const wordOfPick = (p: Pick | undefined): Wording => (!p || "unsure" in p ? null : "own" in p ? p.own.trim() : p.w);

/** A wording in a line: "keep “wax feeble”" or "“grow feeble”". */
const say = (w: Wording | undefined, kjv: string): string => (w === undefined ? "no ruling" : w === null ? `keep “${kjv}”` : `“${w}”`);

/** After a practice card: each spot, what the helper said and how Raymond ruled it. */
export function practiceRows(spots: SpotView[], ruled: { key: string; ruled: Wording | undefined }[], picks: (Pick | undefined)[]) {
  return spots.map((s, i) => {
    const p = picks[i], r = ruled.find((x) => x.key === s.key)?.ruled;
    const mine: Wording | undefined = !p || "unsure" in p ? undefined : "own" in p ? p.own.trim() : p.w;
    return {
      kjv: s.kjv, ref: s.ref,
      mine: !p || "unsure" in p ? "not sure" : say(mine, s.kjv),
      ruled: say(r, s.kjv),
    };
  });
}

/** One answer on a hard card. */
export interface HardAnswer { spot: string; name: string; value: Value; reason: string | null }
export interface Choice { wording: Wording; label: string; by: { name: string; reason: string | null }[] }

/**
 * Everything Raymond can rule a hard card's spot to: the listed wordings, the judge's, and every helper's, each once,
 * with who gave it. "Not sure" answers are listed apart.
 */
export function hardChoices(s: SpotView, judge: Wording | undefined, answers: HardAnswer[]): { choices: Choice[]; unsure: string[] } {
  const choices: Choice[] = [];
  const add = (w: Wording, who?: { name: string; reason: string | null }) => {
    let c = choices.find((x) => norm(x.wording) === norm(w));
    if (!c) choices.push(c = { wording: w, label: say(w, s.kjv), by: [] });
    if (who) c.by.push(who);
  };
  for (const o of s.options) add(o.wording);
  if (judge !== undefined) add(judge, { name: "Judge", reason: null });
  const mine = answers.filter((a) => a.spot === s.key);
  for (const a of mine) if ("w" in a.value) add(a.value.w, { name: a.name, reason: a.reason });
  return { choices, unsure: mine.filter((a) => "unsure" in a.value).map((a) => a.name) };
}

/**
 * Per book: checks decided (or saved), still open, and hard, in the order books are worked through. `left` is how many
 * of the open ones this person can still answer; the rest wait for someone else.
 */
export function progressRows(books: Record<string, Record<string, number>>, order: string[], left?: Record<string, number>) {
  const codes = Object.keys(books).sort((a, b) => rank(order, a) - rank(order, b));
  return codes.map((book) => {
    const n = (k: string) => books[book]?.[k] ?? 0;
    const done = n("decided") + n("applied");
    return { book, done, open: n("open"), left: left ? (left[book] ?? 0) : n("open"), hard: n("hard"), total: done + n("open") + n("hard") };
  });
}

type Row = ReturnType<typeof progressRows>[number];
/**
 * The book home's main button goes to: the one this person last checked in while it has checks left for them, else the first
 * book in order that nobody is working in, else the one with fewest people, so helpers spread across the Bible.
 */
export function homeBook(rows: Row[], active: Record<string, number>, last: string | undefined): { row: Row; carry: boolean } | undefined {
  const open = rows.filter((r) => r.left > 0), mine = open.find((r) => r.book === last);
  if (mine) return { row: mine, carry: true };
  const quiet = [...open].sort((a, b) => (active[a.book] ?? 0) - (active[b.book] ?? 0))[0];
  return quiet && { row: quiet, carry: false };
}

const rank = (order: string[], b: string) => { const i = order.indexOf(b); return i < 0 ? 1e3 : i; };

/**
 * A spot's options in an order fixed by the card, so the first one listed isn't always "keep" and a helper who taps
 * the top option every time doesn't lean every card the same way.
 */
export function shuffled<T extends { label: string }>(options: T[], seed: string): T[] {
  const h = (s: string) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return x >>> 0; };
  return [...options].sort((a, b) => h(`${seed}|${a.label}`) - h(`${seed}|${b.label}`));
}

/** A helper's unsent picks as saved in the browser, if they still fit a card with this many spots. */
export function draftOf(saved: string | null, spots: number): { picks: (Pick | undefined)[]; reason: string } | null {
  const d = JSON.parse(saved ?? "null") as { picks?: (Pick | null)[]; reason?: string } | null;
  if (d?.picks?.length !== spots) return null;
  return { picks: d.picks.map((p) => p ?? undefined), reason: d.reason ?? "" };
}

/**
 * What to tell the person when a request fails, or null when it didn't. Access answers a request whose sign-in ran
 * out with a redirect to its login page, which the page sees as an opaque redirect.
 */
export function failMessage(r: { type: string; status: number; ok: boolean }, error: string | undefined): string | null {
  if (r.type === "opaqueredirect" || r.status === 401) return "Your sign-in ran out. Reload the page to sign in again; your picks are kept.";
  return r.ok ? null : (error ?? `Something went wrong (${r.status}).`);
}

/** Puts each spot's options in the card's own order, so the judge's answer isn't always first. Returns the spot count. */
export function shuffleSpots(view: CardView, id: string): number {
  for (const s of view.spots) s.options = shuffled(s.options, `${id}|${s.key}`);
  return view.spots.length;
}

export const emptyPicks = (spots: number) => ({ picks: Array.from({ length: spots }, (): Pick | undefined => undefined), reason: "" });
