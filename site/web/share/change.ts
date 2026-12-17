// The share for one finished change in the reader.
import type { Book, Item, Run } from "../model";
import type { Subject } from "./sheet";

const struck = (r: Run) => /\bdel\b/.test(r[1]), added = (r: Run) => /\bins\b/.test(r[1]);
const text = (rs: Run[]) => rs.filter((r) => !r[3] && !struck(r)).map((r) => r[0]).join("");

/**
 * The reason, if it helps someone who has never seen the site: not one that points at our glossary or the marks in the
 * text, and without the Greek or Hebrew.
 */
export function shareReason(why: string): string | undefined {
  if (/glossary|the rules|marked (pl|sg)|same word as/i.test(why)) return undefined;
  return why.replace(/\s*\([^)]*[\u0370-\u03ff\u1f00-\u1fff\u0590-\u05ff][^)]*\)/g, "").replace(/(?<![A-Za-z])'([^']+)'(?![A-Za-z])/g, "“$1”").replace(/"([^"]+)"/g, "“$1”");
}

/** The verse with this change marked and every other one already made, its reason, and a link to it. */
export function changeSubject(book: Book, i: Item): Subject {
  const [ch, v, , , inline] = book.verses[i.vi]!, ref = `${book.name} ${ch}:${v}`;
  const has = (r: Run) => r[2].split(",").includes(i.k), first = inline.findIndex(has), last = inline.findLastIndex(has), here = inline.filter(has);
  // Two changes side by side are struck and replaced together, so take the words as the text shows them.
  const was = here.filter(struck).map((r) => r[0]).join(" ") || i.from, now = here.filter(added).map((r) => r[0]).join(" ") || i.to;
  return { words: i.from, shares: [{
    label: "Change", message: `“${was}” in ${ref} is now “${now}”. https://kjmebible.com/?book=${book.code}#${ch}:${v}`,
    picture: {
      kind: "change", ref, why: shareReason(i.why), foot: "King James in today's English",
      before: text(inline.slice(0, Math.max(first, 0))), words: [{ t: was, as: "old" }, { t: " " }, { t: now, as: "new" }], after: text(inline.slice(last + 1)),
    },
  }] };
}
