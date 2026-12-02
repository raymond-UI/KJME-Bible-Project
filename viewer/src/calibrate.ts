// Calibrating the blind judge: the person answers a random sample of open cards with the judge hidden, and the
// viewer then says how often they and the judge agreed, pile by pile, and how long a card took. Kept pure so it can
// be tested without a browser; the sample and the answers live in the browser, never in the run.
import type { Answer } from "./answers";
import { isDrift, isProp, judgeAnswers, judgeDrift, judgeOf, judgeReady, judgeRulings, judgeSummary, type Call } from "./judged";
import type { DriftAnswer, DriftGroup, GlossaryRuling, Pile } from "./types";

/** An answer reduced to what agreement turns on: per verse (or entry), the wording or verdict, lowercased. */
export type Norm = Record<string, string>;

export interface Calib {
  run: string;
  keys: string[];
  /** The judge's answer to each sampled card, taken when the sample was drawn (a ruled proposal leaves the export). */
  judge: Record<string, { norm: Norm; pile: Pile; summary: string; label: string }>;
  started: number;
  mine: Record<string, { norm: Norm; at: number }>;
}

/** How many of each pile to draw: the bulk-confirm pile weighs most, since it is the one saved without reading. */
const QUOTA: [Pile, number][] = [["confirm", 10], ["look", 5], ["review", 5]];

const low = (s: string | null, keep: string) => (s ?? keep).trim().toLowerCase();

export const normAnswers = (list: Answer[]): Norm => Object.fromEntries(list.map((a) => [`${a.verse_id}|${a.kjv}`, low(a.wording, a.kjv)]));
export const normRulings = (list: GlossaryRuling[]): Norm => Object.fromEntries(list.map((r) => [r.id, r.verdict]));
export const normDrift = (f: DriftGroup, list: DriftAnswer[]): Norm => Object.fromEntries(list.map((a) => [a.verse_id, low(a.wording, f.kjv_form)]));

function judgeNorm(c: Call): Norm | null {
  if (isProp(c)) { const r = judgeRulings(c.g); return r && normRulings(r); }
  if (isDrift(c)) { const a = judgeDrift(c.f); return a && normDrift(c.f, a); }
  const a = judgeAnswers(c);
  return a && normAnswers(a);
}

function shuffled<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

/** Draw the sample from the open cards the judge answered in full, by pile quota, topped up from any pile if one runs short. */
export function drawSample(run: string, open: Call[], label: (c: Call) => string, rand: () => number = Math.random, now = Date.now()): Calib {
  const ready = shuffled(open.filter(judgeReady), rand);
  const picked: Call[] = [];
  for (const [p, n] of QUOTA) picked.push(...ready.filter((c) => judgeOf(c)!.pile === p).slice(0, n));
  const want = QUOTA.reduce((s, [, n]) => s + n, 0);
  picked.push(...ready.filter((c) => !picked.includes(c)).slice(0, want - picked.length));
  const order = shuffled(picked, rand);
  const judge = Object.fromEntries(order.map((c) => [c.key, { norm: judgeNorm(c)!, pile: judgeOf(c)!.pile, summary: judgeSummary(c), label: label(c) }]));
  return { run, keys: order.map((c) => c.key), judge, started: now, mine: {} };
}

/** Whether the person's answer is the judge's, verse by verse (or entry by entry). */
export const agrees = (judge: Norm, mine: Norm) =>
  Object.keys(judge).length === Object.keys(mine).length && Object.entries(judge).every(([k, v]) => mine[k] === v);

/** The card key a save is made under: a held passage saves under its batch. */
export const cardKey = (saveKey: string) => (saveKey.includes("|") ? saveKey : "d|" + saveKey);

export interface CalibReport {
  done: number; total: number; agreed: number;
  byPile: { pile: Pile; agreed: number; done: number }[];
  /** Median seconds between one answer and the next, the first counted from the start. */
  secs: number | null;
  differ: { key: string; label: string; summary: string }[];
}

export function report(c: Calib): CalibReport {
  const done = c.keys.filter((k) => c.mine[k]);
  const ok = (k: string) => agrees(c.judge[k]!.norm, c.mine[k]!.norm);
  const byPile = QUOTA.map(([pile]) => {
    const here = done.filter((k) => c.judge[k]!.pile === pile);
    return { pile, done: here.length, agreed: here.filter(ok).length };
  }).filter((p) => p.done);
  const times = done.map((k) => c.mine[k]!.at).sort((a, b) => a - b);
  const gaps = times.map((t, i) => (t - (i ? times[i - 1]! : c.started)) / 1000).sort((a, b) => a - b);
  const secs = gaps.length ? Math.round(gaps[Math.floor((gaps.length - 1) / 2)]!) : null;
  const differ = done.filter((k) => !ok(k)).map((k) => ({ key: k, label: c.judge[k]!.label, summary: c.judge[k]!.summary }));
  return { done: done.length, total: c.keys.length, agreed: done.length - differ.length, byPile, secs, differ };
}

/** A card's name in the report. */
export function callLabel(c: Call): string {
  if ("w" in c) return `“${c.w.forms.join("”, “")}”`;
  if ("g" in c) return `Glossary “${c.g.kjv_form}”`;
  if ("f" in c) return `“${c.f.kjv_form}” across the book`;
  return c.d.passage;
}
