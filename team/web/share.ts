// What a helper can share after sending a check: each disputed spot as a question for friends, and their own pick.
import { LETTERS, type Picture } from "../../site/web/share/picture";
import type { Share, Subject } from "../../site/web/share/sheet";
import { shown, type CardView, type Pick, type SpotView } from "./logic";

/** A question picture before its prompt line. */
type Asked = Omit<Picture, "foot">;
const SITE = "https://kjmebible.com";

/** A spot's verse with its book. Some checks already name the book; some give only "1:4". */
const refOf = (s: SpotView, book: string) => (/^\d+:/.test(s.ref) ? `${book} ${s.ref}` : s.ref);

/** "A or B", "A, B or C". */
const letters = (n: number) => { const l = LETTERS.slice(0, n).split(""); return `${l.slice(0, -1).join(", ")} or ${l.at(-1)}`; };

function question(s: SpotView, ref: string): Share {
  const options = [...new Set(s.options.map((o) => o.label))].slice(0, LETTERS.length), n = options.length;
  const base: Asked = { kind: "ask", before: s.parts[0], words: [{ t: s.parts[1], as: "mark" }], after: s.parts[2], ref };
  // With only the King James wording on offer there is nothing to choose between, so it asks for theirs.
  if (n < 2) return { label: "Question", message: `How would you say “${s.kjv}” in ${ref} today? ${SITE}`, picture: { ...base, ask: "How would you say this today?", foot: "Reply with your wording" } };
  const ask = `Which reads ${n === 2 ? "better" : "best"}`;
  return { label: "Question", message: `${ask} in ${ref}, ${letters(n)}? ${SITE}`, picture: { ...base, ask: `${ask}?`, options, foot: `Reply ${letters(n)}` } };
}

function myPick(s: SpotView, ref: string, pick: Pick): Share {
  const v = shown(s, pick), base = { kind: "pick", before: s.parts[0], after: s.parts[2], ref } as const;
  return "keep" in v
    ? { label: "My pick", message: `I'd keep “${v.keep}” in ${ref}. Would you? ${SITE}`, picture: { ...base, words: [{ t: v.keep, as: "mark" }], foot: "I'd keep this. Would you?" } }
    : { label: "My pick", message: `I'd say “${v.now}” in ${ref}. What would you pick? ${SITE}`, picture: { ...base, words: [{ t: v.was, as: "old" }, { t: " " }, { t: v.now, as: "new" }], foot: "My pick. What's yours?" } };
}

/**
 * The pictures for a sent check. Helpers answer blind, so "My pick" waits until the check is finished: shared sooner,
 * it could sway whoever answers next.
 */
function subjectsOf(view: CardView, picks: (Pick | undefined)[], finished: boolean, book: string): Subject[] {
  return view.spots.map((s, i) => {
    const ref = refOf(s, book), pick = picks[i], picked = finished && pick && !("unsure" in pick);
    return { words: s.kjv, shares: [question(s, ref), ...(picked ? [myPick(s, ref, pick)] : [])] };
  });
}

/** What the share step is called: the verse, or the passage when the check covers several. */
function shareTitle(view: CardView, book: string): string {
  const refs = new Set(view.spots.map((s) => refOf(s, book)));
  return refs.size === 1 ? [...refs][0]! : view.title;
}

/** A check just sent, ready to share. `status` is what the server said became of it. */
export function sentCheck(view: CardView, picks: (Pick | undefined)[], status: string, book: string): { title: string; subjects: Subject[] } {
  return { title: shareTitle(view, book), subjects: subjectsOf(view, picks, status === "decided" || status === "applied", book) };
}
