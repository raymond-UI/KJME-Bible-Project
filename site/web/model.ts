// A finished book and how its text is drawn: track changes, edited, side by side, or the KJV as it stands.

/** One run of text: [text, class, change id, pronoun mark]. Classes come from the review viewer's export. */
export type Run = [t: string, c: string, k: string, m: string];
/** [KJV words, new words, category, reason for readers] */
export type Change = [from: string, to: string, cat: string, why: string];
/** [chapter, verse, edited runs, KJV runs, tracked runs, changes by id, batch] */
export type Verse = [ch: number, v: number, read: Run[], kjv: Run[], inline: Run[], changes: Record<string, Change>, batch: string];
export interface Book { code: string; name: string; verses: Verse[] }

export type View = "track" | "read" | "split" | "kjv";
export type Tier = "meaning" | "words" | "forms";
export type Tab = "all" | Tier;
export const TIERS: Record<Tab, string> = { all: "All", meaning: "Meaning", words: "Words", forms: "Forms" };
export const KIND: Record<string, string> = {
  shifted_meaning: "Meaning shift", archaic_word: "Old word", syntax: "Word order", spelling: "Spelling",
  verb_form: "Verb form", pronoun_pl: "Plural you", pronoun_sg: "Singular you",
};

const tierOf = (cat: string): Tier =>
  cat === "shifted_meaning" ? "meaning" : ["archaic_word", "syntax", "spelling"].includes(cat) ? "words" : "forms";

export interface Item { id: string; vi: number; k: string; from: string; to: string; cat: string; why: string; tier: Tier }

/** Every change in the book, in Bible order. An item's id is "verse index|change id". */
export const itemsOf = (b: Book): Item[] =>
  b.verses.flatMap((v, vi) => Object.entries(v[5]).map(([k, [from, to, cat, why]]) => ({ id: `${vi}|${k}`, vi, k, from, to, cat, why, tier: tierOf(cat) })));

/** The colour class for a tier. Spelled out so the stylesheet's classes can be traced to here. */
export const tone = (t: Tab) => ({ all: "", meaning: "t-meaning", words: "t-words", forms: "t-forms" })[t];

export const inTab = (i: Item, t: Tab) => t === "all" || i.tier === t;

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The pl/sg mark: only on a "you" that was "ye" or "thee". A "you" the KJV already had gets none. */
export const numberMark = (cat: string) =>
  /^pronoun_(pl|sg)$/.test(cat) ? `<sup class="pl" title="${cat === "pronoun_sg" ? "one person" : "more than one"}">${cat.slice(-2)}</sup>` : "";

/** How a run is drawn: as tracked text, as plain edited text, or as the KJV (no marks). */
export type As = "track" | "read" | "kjv" | "old";

const plain = (t: string, c: string) => (c === "it" ? `<i>${esc(t)}</i>` : esc(t));

/** Track changes: struck old words, highlighted new ones, the rest as is. */
function tracked(c: string, attrs: string, txt: string, mark: string): string {
  if (/\bdel\b/.test(c)) return `<del ${attrs}>${txt}</del>`;
  return /\bins\b/.test(c) ? `<ins ${attrs}>${txt}</ins>${mark}` : txt;
}

const attrsOf = (id: string, item: Item | undefined, active: string | null) =>
  `class="u ${tone(item?.tier ?? "forms")}${active === id ? " on" : ""}" data-k="${id}"`;

const markOf = (item: Item | undefined, as: As) => (item && as !== "old" ? numberMark(item.cat) : "");

function run(byId: Map<string, Item>, vi: number, [t, c, k]: Run, as: As, active: string | null): string {
  if (!k || as === "kjv") return plain(t, c);
  const id = `${vi}|${k}`, item = byId.get(id);
  const attrs = attrsOf(id, item, active), mark = markOf(item, as);
  return as === "track" ? tracked(c, attrs, esc(t), mark) : `<span ${attrs}>${esc(t)}</span>${mark}`;
}

export const runs = (byId: Map<string, Item>, vi: number, rs: Run[], as: As, active: string | null) =>
  rs.filter((r) => !r[3]).map((r) => run(byId, vi, r, as, active)).join(""); // the export's own pronoun marks go; the site draws its own
