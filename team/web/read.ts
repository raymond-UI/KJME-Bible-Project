// Reading a chapter whole: each verse on its own line, the words still open marked in place, and a sheet to answer
// one of them without leaving the text. The book and chapter switcher sits in the header bar so it is always in
// reach. Plain data in, HTML out, so it can be tested without a browser.
import type { Value } from "../src/rule";
import { runsOver, shuffled, type Pick, type Run, type SpotView } from "./logic";
import { BOOKS, bookName, esc } from "./views";

/** A word open in the chapter: the check it is on, what is asked, and this person's answer if they gave one. */
export interface ReadSpot { card: string; kind: string; question: string; context?: string; spot: SpotView; v: number; mine?: { value: Value; reason?: string } }
export interface Chapter { book: string; ch: number; verses: [number, string][] | null; spots: ReadSpot[] }
/** Books with text on the site: their chapter count, and per chapter the words this person has still to answer. */
export type Books = Record<string, { chapters: number; open: Record<number, number> }>;
export interface Place { book: string; ch: number; v?: number }

/** What the read page has on screen. `at` is the word whose sheet is open; `find` is the book picker, when open. */
export interface Reading {
  place: Place; chapter?: Chapter; books?: Books;
  at?: number; pick?: Pick; reason: string;
  find?: { q: string; book?: string };
}

const CODES = Object.keys(BOOKS), NT = CODES.indexOf("MAT");

// ---- addresses ---------------------------------------------------------------------------------------------

/** The place a read address names: #/read/MAT/6 or #/read/MAT/6/10. */
export function placeIn(hash: string): Place | null {
  const m = /^#\/?read\/([0-9A-Z]{3})\/(\d+)(?:\/(\d+))?$/i.exec(hash);
  if (!m) return null;
  return { book: m[1]!.toUpperCase(), ch: Number(m[2]), ...(m[3] ? { v: Number(m[3]) } : {}) };
}

export const readHash = (p: Place) => `#/read/${p.book}/${p.ch}${p.v ? `/${p.v}` : ""}`;

const squash = (s: string) => s.toLowerCase().replace(/[\s.]/g, "");
const SHORT: Record<string, string> = { mt: "MAT", mk: "MRK", mr: "MRK", lk: "LUK", jn: "JHN", jhn: "JHN", ps: "PSA", psalm: "PSA", song: "SNG", sos: "SNG", jdg: "JDG", judg: "JDG", phil: "PHP", php: "PHP", phm: "PHM", jas: "JAS", jude: "JUD", ezek: "EZK", ez: "EZK" };

/** The book a typed name means: a short form people use, else the first book whose name starts with it. */
function bookFor(typed: string): string | undefined {
  const t = squash(typed);
  if (!t) return undefined;
  return SHORT[t] ?? CODES.find((c) => squash(BOOKS[c]!).startsWith(t)) ?? CODES.find((c) => c.toLowerCase() === t);
}

/** A typed reference, like "John 3:16", "isa 53", or "1 cor 13 4", as a place; null if it doesn't name one. */
export function findRef(typed: string, books: Books | undefined): Place | null {
  const m = /^\s*(\d?\s*[a-z][a-z. ]*?)\.?\s*(\d+)(?:\s*[:. ]\s*(\d+))?\s*$/i.exec(typed);
  const book = m && bookFor(m[1]!);
  if (!m || !book) return null;
  const last = books?.[book]?.chapters ?? 150;
  return { book, ch: Math.max(1, Math.min(Number(m[2]), last)), ...(m[3] ? { v: Number(m[3]) } : {}) };
}

/** The books whose name holds what was typed, when it isn't a reference. */
export const booksLike = (typed: string): string[] => { const t = squash(typed); return CODES.filter((c) => squash(BOOKS[c]!).includes(t)); };

// ---- the text ----------------------------------------------------------------------------------------------


/**
 * A verse split around its open words. Each word sits where its check says (after its verse's opening part); if the
 * text has moved since, at the first place the words appear. A word that can't be found, or would overlap another,
 * isn't marked.
 */
export function verseRuns(text: string, spots: ReadSpot[], indexes: number[]): Run[] {
  const spans: { from: number; to: number; i: number }[] = [];
  for (const i of indexes) {
    const s = spots[i]!.spot, at = text.startsWith(s.kjv, s.parts[0].length) ? s.parts[0].length : text.indexOf(s.kjv);
    if (at < 0 || !s.kjv || spans.some((x) => at < x.to && x.from < at + s.kjv.length)) continue;
    spans.push({ from: at, to: at + s.kjv.length, i });
  }
  const runs = runsOver(text, spans.sort((a, b) => a.from - b.from));
  return runs.length ? runs : [{ text: "" }];
}

/** What a word reads as now: the person's wording once they answered, else the King James words. */
export function wordShown(s: ReadSpot): string {
  const v = s.mine?.value;
  return v && "w" in v && v.w !== null ? v.w : s.spot.kjv;
}

/** The next word to answer after the one open (or from the top): the first unanswered one below it, else above. */
export function nextOpen(spots: ReadSpot[], after: number | undefined): number | undefined {
  const left = spots.map((s, i) => ({ s, i })).filter(({ s, i }) => !s.mine && i !== after);
  const from = after === undefined ? -1 : spots[after]!.v;
  return (left.find(({ s, i }) => s.v > from || (s.v === from && i > (after ?? -1))) ?? left[0])?.i;
}

/** The answer a pick sends; none for an empty own wording. */
export function valueOf(p: Pick | undefined): Value | null {
  if (!p) return null;
  if ("unsure" in p) return { unsure: true };
  if ("own" in p) return p.own.trim() ? { w: p.own.trim() } : null;
  return { w: p.w };
}

/** The pick an earlier answer stands for, so the sheet opens with it chosen. */
export function pickOf(s: ReadSpot): Pick | undefined {
  const v = s.mine?.value;
  if (!v) return undefined;
  if ("unsure" in v) return { unsure: true };
  return v.w === null || s.spot.options.some((o) => o.wording === v.w) ? { w: v.w } : { own: v.w };
}

/** How many words are left to answer in a chapter: from the chapter on screen, else the book counts. */
export const leftIn = (r: Reading, book: string, ch: number): number =>
  r.chapter && r.chapter.book === book && r.chapter.ch === ch ? r.chapter.spots.filter((s) => !s.mine).length : (r.books?.[book]?.open[ch] ?? 0);

const bookLeft = (r: Reading, book: string) => Object.entries(r.books?.[book]?.open ?? {}).reduce((a, [ch, n]) => a + (r.chapter?.book === book && r.chapter.ch === Number(ch) ? leftIn(r, book, Number(ch)) : n), 0);

// ---- what the page does -----------------------------------------------------------------------------------

const order = (code: string) => { const i = CODES.indexOf(code); return i < 0 ? 99 : i; };

/** Where reading starts: where the person left off, else the first chapter with words to answer, else Genesis 1. */
export function startPlace(books: Books, last: Place | null): Place {
  if (last && books[last.book]) return { book: last.book, ch: last.ch };
  for (const [book, b] of Object.entries(books).sort(([a], [z]) => order(a) - order(z))) {
    const ch = Object.entries(b.open).find(([, n]) => n > 0)?.[0];
    if (ch) return { book, ch: Number(ch) };
  }
  return { book: "GEN", ch: 1 };
}

export const sameChapter = (c: Chapter | undefined, p: Place): boolean => c?.book === p.book && c.ch === p.ch;

/** Opens the sheet on a word, with the person's earlier answer chosen. False if there is no such word. */
export function openAt(r: Reading, i: number): boolean {
  const s = r.chapter?.spots[i];
  if (!s) return false;
  r.at = i; r.pick = pickOf(s); r.reason = s.mine?.reason ?? ""; r.find = undefined;
  return true;
}

/** Closes the sheet or the picker. False if neither was open. */
export function closeIn(r: Reading): boolean {
  if (r.at === undefined && !r.find) return false;
  r.at = undefined; r.pick = undefined; r.find = undefined;
  return true;
}

/**
 * How far to scroll so a word at `top` stays in sight: above the sheet on a phone, to the left of it on a wide
 * screen. 0 when it already is.
 */
export function scrollFor(top: number, height: number, wide: boolean, sheet = 0): number {
  const room = wide ? height : height - sheet;
  if (top >= 70 && top <= room - 40) return 0;
  return top - (wide ? height * 0.35 : 52 + (room - 52) * 0.45);
}

/** Where the picker scrolls so the open book sits near its top: only when it is low down, unless `always`. */
export const pickerScroll = (top: number, pane: { scrollTop: number; clientHeight: number }, always: boolean): number =>
  always || top - pane.scrollTop > pane.clientHeight * 0.5 ? top - 64 : pane.scrollTop;

/** What a key does on the read page. */
export const keyAction = (key: string, id: string): "close" | "jump" | null =>
  key === "Escape" ? "close" : key === "Enter" && id === "read-q" ? "jump" : null;

/** A book row tapped in the picker: its chapters open, or close if they were open. False if the picker is shut. */
export function toggleBookIn(r: Reading, code: string | undefined): boolean {
  if (!r.find) return false;
  r.find.book = r.find.book === code ? undefined : code;
  return true;
}

/** Opens the picker on the book on screen. */
export function openPicker(r: Reading): void {
  r.at = undefined; r.find = { q: "", book: r.place.book };
}

/** The answer the open sheet would save, if it has one. */
export interface Save { book: string; ch: number; card: string; spot: ReadSpot; value: Value; reason: string }
export function saveOf(r: Reading): Save | null {
  const c = r.chapter, s = r.at === undefined ? undefined : c?.spots[r.at], value = valueOf(r.pick);
  return c && s && value ? { book: c.book, ch: c.ch, card: s.card, spot: s, value, reason: r.reason.trim() } : null;
}

export const answerBody = (x: Save) => ({ card: x.card, answers: [{ key: x.spot.spot.key, value: x.value, ...(x.reason ? { reason: x.reason } : {}) }] });

/** After a save: the word marked answered, the count down by one, the sheet closed. Returns what to tell the person. */
export function saved(r: Reading, x: Save): string {
  const open = r.books?.[x.book]?.open;
  if (!x.spot.mine && open?.[x.ch]) open[x.ch]!--;
  x.spot.mine = { value: x.value, ...(x.reason ? { reason: x.reason } : {}) };
  r.at = undefined; r.pick = undefined; r.reason = "";
  const left = leftIn(r, x.book, x.ch), where = `${bookName(x.book)} ${x.ch}`;
  return left ? `Saved. ${left} left in ${where}.` : `Saved. That's every marked word in ${where}.`;
}

// ---- HTML --------------------------------------------------------------------------------------------------

const CHEVRON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>`;
const SEARCH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>`;
const CLOSE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

/** The header's switcher: the book and chapter on screen, opening the picker, and a search button. */
export function readSwitch(r: Reading): string {
  return `<button class="where${r.find ? " on" : ""}" data-act="find" aria-expanded="${r.find ? "true" : "false"}">${esc(bookName(r.place.book))} ${r.place.ch}${CHEVRON}</button>
    <button class="ic" data-act="search" aria-label="Go to a verse">${SEARCH}</button>`;
}

function spotButton(s: ReadSpot, i: number, at: number | undefined): string {
  const v = s.mine?.value, cls = !v ? "" : "unsure" in v ? " unsure" : " done";
  return `<button class="rspot${cls}${i === at ? " cur" : ""}" data-read="${i}">${esc(wordShown(s))}</button>`;
}

function verseLine(c: Chapter, [v, text]: [number, string], at: number | undefined, lit: number | undefined): string {
  const here = c.spots.flatMap((s, i) => (s.v === v ? [i] : []));
  const runs = verseRuns(text, c.spots, here);
  const marked = runs.filter((x) => x.spot !== undefined).map((x) => x.spot!);
  const cls = marked.length ? (marked.every((i) => c.spots[i]!.mine) ? " has all" : " has") : "";
  const lineLit = lit === v || (at !== undefined && c.spots[at]?.v === v);
  return `<span class="v${cls}${lineLit ? " lit" : ""}" id="v${v}"><span class="vn">${v}</span>${runs.map((x) => (x.spot === undefined ? esc(x.text) : spotButton(c.spots[x.spot]!, x.spot, at))).join("")}</span>`;
}

const chapterLink = (book: string, ch: number, label: string) => `<a href="${readHash({ book, ch })}">${label}</a>`;

function chapterNav(r: Reading): string {
  const { book, ch } = r.place, last = r.books?.[book]?.chapters ?? ch, i = CODES.indexOf(book);
  const prevBook = CODES.slice(0, i).reverse().find((c) => r.books?.[c]), nextBook = CODES.slice(i + 1).find((c) => r.books?.[c]);
  const prev = ch > 1 ? chapterLink(book, ch - 1, `‹ ${esc(bookName(book))} ${ch - 1}`) : prevBook ? chapterLink(prevBook, r.books![prevBook]!.chapters, `‹ ${esc(bookName(prevBook))} ${r.books![prevBook]!.chapters}`) : "<span></span>";
  const next = ch < last ? chapterLink(book, ch + 1, `${esc(bookName(book))} ${ch + 1} ›`) : nextBook ? chapterLink(nextBook, 1, `${esc(bookName(nextBook))} 1 ›`) : "<span></span>";
  return `<nav class="chapnav">${prev}${next}</nav>`;
}

/** The line above the text: how many words are left to answer here. */
function leftLine(c: Chapter): string {
  const left = c.spots.filter((s) => !s.mine).length;
  if (!c.spots.length) return `<p class="left">Nothing to answer in this chapter.</p>`;
  return `<p class="left">${left ? `<b>${left}</b> marked word${left === 1 ? "" : "s"} to answer. Tap one.` : "You've answered every marked word here."}</p>`;
}

function nextPill(c: Chapter, at: number | undefined): string {
  const i = nextOpen(c.spots, at);
  return i === undefined ? "" : `<div class="foot" data-live="read-foot"><button class="next" data-read="${i}">Next to answer <span>${c.ch}:${c.spots[i]!.v}</span></button></div>`;
}

/** The chapter: its text with the open words marked, the way to the chapters either side, and the next-word pill. */
export function readPage(r: Reading, lit?: number): string {
  const c = r.chapter;
  if (!c) return `<main class="pad read"><p class="small">Loading…</p></main>`;
  if (!c.verses) return `<main class="pad read"><p class="sub">${esc(bookName(c.book))} ${c.ch} isn't on the site yet.</p>${chapterNav(r)}</main>`;
  return `<div class="reading${r.at !== undefined ? " open" : ""}">
    <main class="pad read">${leftLine(c)}<div class="text">${c.verses.map((v) => verseLine(c, v, r.at, lit)).join("")}</div>${chapterNav(r)}</main>
    ${r.at === undefined && !r.find ? nextPill(c, undefined) : ""}
    ${r.at !== undefined ? `<div class="scrim" data-act="close"></div><aside class="sheet" aria-label="Answer">${sheet(r)}</aside>` : ""}
  </div>${r.find ? picker(r) : ""}`;
}

/** One choice in the sheet. */
function opt(value: Pick, on: boolean, label: string): string {
  return `<button class="opt${on ? " on" : ""}" data-rpick="${esc(JSON.stringify(value))}"><span class="dot"></span><span class="grow">${label}</span></button>`;
}

/** The answer sheet for the open word: what is asked, the wordings in the check's own order, and Save. */
function sheet(r: Reading, busy = false): string {
  const c = r.chapter!, s = c.spots[r.at!]!, p = r.pick, same = (x: Pick) => JSON.stringify(x) === JSON.stringify(p);
  const options = shuffled(s.spot.options, `${s.card}|${s.spot.key}`);
  const own = !!p && "own" in p;
  return `<div data-live="sheet"><div class="grab"></div>
    <div class="sh-top"><span class="ref">${esc(bookName(c.book))} ${c.ch}:${s.v}</span><button class="ic x" data-act="close" aria-label="Close">${CLOSE}</button></div>
    <h2 class="q">${esc(s.question)}</h2>
    ${s.context ? `<details class="why"><summary>Why it's asked</summary><p>${esc(s.context)}</p></details>` : ""}
    ${options.map((o) => opt({ w: o.wording }, same({ w: o.wording }), `<span class="w">${esc(o.label)}</span>${o.wording === null ? `<span class="tag">KJV</span>` : ""}`)).join("")}
    ${opt({ own: own ? (p as { own: string }).own : "" }, own, `<span class="soft">Write my own wording</span>`)}
    ${own ? `<input class="field" id="read-own" data-rown placeholder="Your wording" value="${esc((p as { own: string }).own)}" autocomplete="off">` : ""}
    ${opt({ unsure: true }, same({ unsure: true }), `<span class="soft">Not sure</span>`)}
    <textarea class="field reason" id="read-reason" data-rreason rows="2" placeholder="Why? (optional)">${esc(r.reason)}</textarea>
    ${saveButton(r, busy)}</div>`;
}

export const saveButton = (r: Reading, busy = false) =>
  `<button class="btn wide" data-act="read-save" data-live="read-save"${valueOf(r.pick) && !busy ? "" : " disabled"}>${busy ? "Saving…" : "Save"}</button>`;

/** The book picker under the header: a search box, then every book in Bible order, the open one with its chapters. */
function picker(r: Reading): string {
  const f = r.find!;
  return `<div class="pick"><div class="pick-in">
    <label class="go">${SEARCH}<input id="read-q" data-rfind placeholder="Book or verse, like John 3:16" value="${esc(f.q)}" autocomplete="off" enterkeyhint="go"></label>
    ${pickList(r)}
  </div></div>`;
}

/** The picker's list, redrawn as the person types. */
function pickList(r: Reading): string {
  const f = r.find!, ref = f.q.trim() ? findRef(f.q, r.books) : null;
  const shown = ref ? [ref.book] : f.q.trim() ? booksLike(f.q) : CODES;
  const head = (i: number) => (f.q.trim() || (i !== 0 && i !== NT) ? "" : `<div class="testament">${i === 0 ? "Old Testament" : "New Testament"}</div>`);
  const rows = shown.map((code) => `${head(CODES.indexOf(code))}${bookRow(r, code, ref ? ref.book : f.book)}`).join("");
  const jump = ref ? `<button class="jump" data-act="jump">Go to ${esc(bookName(ref.book))} ${ref.ch}${ref.v ? `:${ref.v}` : ""}</button>` : "";
  return `<div data-live="pick-list">${jump}${rows || `<p class="small none">No book called “${esc(f.q.trim())}”.</p>`}</div>`;
}

function bookRow(r: Reading, code: string, open: string | undefined): string {
  const b = r.books?.[code];
  if (!b) return `<div class="bk off">${esc(bookName(code))}<small>Not on the site yet</small></div>`;
  const left = bookLeft(r, code), on = code === open;
  const chapters = on ? `<div class="chs">${Array.from({ length: b.chapters }, (_, i) => i + 1).map((ch) => {
    const here = code === r.place.book && ch === r.place.ch, has = leftIn(r, code, ch) > 0;
    return `<a href="${readHash({ book: code, ch })}" data-act="close-find" class="${here ? "on" : ""}${has ? " has" : ""}"${has ? ` aria-label="Chapter ${ch}, words to answer"` : ""}>${ch}</a>`;
  }).join("")}</div>` : "";
  return `<button class="bk${on ? " on" : ""}" data-rbook="${code}" aria-expanded="${on}">${esc(bookName(code))}<small${left ? "" : ` class="none"`}>${left ? `${left} to answer` : "Nothing to answer"}</small></button>${chapters}`;
}
