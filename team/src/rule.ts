// The decision rule, kept pure so it can be tested on its own. One "spot" is one disputed span in one verse; a
// card holds one or more. Each spot is decided on its own: the judge's answer counts as one vote, each helper's as
// one, and "Not sure" counts as none. Two matching votes that nothing else equals decide it. A spot still undecided
// after three real answers, or after five people looked at it, goes to Raymond.

/** A wording for a spot: a string changes the KJV words, null keeps them. */
export type Wording = string | null;
/** One helper's answer to one spot. */
export type Value = { w: Wording } | { unsure: true };
export interface Vote { name: string; value: Value }

export type Outcome =
  | { status: "open" }
  | { status: "decided"; wording: Wording; by: string[]; judge: boolean }
  | { status: "hard" };

/** Real answers a spot may gather before it goes to Raymond. */
const MAX_ANSWERS = 3;
/** People who may look at a spot, "Not sure" included, before it goes to Raymond, so it can't go round for ever. */
const MAX_PEOPLE = 5;

/** The form two wordings are compared in: case, spacing and edge punctuation don't make them differ. */
export const norm = (w: Wording): string => (w === null ? "\u0000keep" : w.toLowerCase().replace(/\s+/g, " ").replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, ""));

/**
 * A typed wording as a vote: blank is no answer, and wording equal to the KJV words keeps them, so "wax feeble"
 * typed for "wax feeble" counts with a vote to keep. A full stop or comma typed at the end goes, unless the KJV
 * words end with one too, since the wording is set into the middle of a verse.
 */
export function wordingOf(typed: Wording, kjv: string): Wording | undefined {
  if (typed === null) return null;
  let t = typed.replace(/\s+/g, " ").trim();
  if (!/[.,;:!?]$/.test(kjv)) t = t.replace(/[\s.,;:!?]+$/, "");
  if (!t) return undefined;
  return norm(t) === norm(kjv) ? null : t;
}

type Tally = { wording: Wording; by: string[]; judge: boolean };
const count = (t: Tally) => t.by.length + (t.judge ? 1 : 0);

/** The winning wording among these votes, if two or more agree, a helper among them, and nothing ties it. */
function winner(judge: Wording | undefined, votes: Vote[]): Tally | undefined {
  const tally = new Map<string, Tally>();
  const add = (w: Wording, name: string | null) => {
    const k = norm(w), t = tally.get(k) ?? { wording: w, by: [], judge: false };
    if (name === null) t.judge = true; else t.by.push(name);
    tally.set(k, t);
  };
  if (judge !== undefined) add(judge, null);
  for (const v of votes) if ("w" in v.value) add(v.value.w, v.name);
  const [top, next] = [...tally.values()].sort((a, b) => count(b) - count(a));
  // A helper's vote must be in it: the judge alone never decides.
  return top && count(top) >= 2 && top.by.length && (!next || count(next) < count(top)) ? top : undefined;
}

/**
 * How a spot stands. `judge` is undefined when the judge gave no answer; then two helpers have to agree.
 * Helpers' votes are in the order they answered. Once a spot is decided it stays so, whatever later helpers say on
 * the same card. The wording saved is the listed one, or the judge's, when it matches; else the first helper's.
 */
export function decide(judge: Wording | undefined, votes: Vote[], listed: Wording[] = []): Outcome {
  for (let k = 1; k <= votes.length; k++) {
    const top = winner(judge, votes.slice(0, k));
    if (!top) continue;
    const wording = listed.find((w) => norm(w) === norm(top.wording)) ?? top.wording;
    return { status: "decided", wording, by: top.by, judge: top.judge };
  }
  const real = votes.filter((v) => "w" in v.value).length;
  return real >= MAX_ANSWERS || votes.length >= MAX_PEOPLE ? { status: "hard" } : { status: "open" };
}

/** A card's state from its spots: open while any spot is, hard if any went to Raymond, else decided. */
export function cardStatus(outcomes: Outcome[]): "open" | "decided" | "hard" {
  // A card with nothing to answer is never decided by default.
  if (!outcomes.length || outcomes.some((o) => o.status === "open")) return "open";
  return outcomes.some((o) => o.status === "hard") ? "hard" : "decided";
}

/**
 * Whether a decided card also goes to a second helper, to measure how often helpers agree. About one card in five,
 * fixed by its id so it doesn't change between requests.
 */
export function sampled(id: string, every = 5): boolean {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % every === 0;
}
