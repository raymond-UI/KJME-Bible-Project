// The screen's pages as HTML strings, built from plain data so they can be tested without a browser. Every piece of
// text from a card or a person goes through `esc`.
import { SHARE_ICON } from "../../site/web/share/sheet";
import type { Wording } from "../src/rule";
import type { Card } from "../src/types";
import { answersOf, hardChoices, homeBook, practiceRows, progressRows, shown, verses, type CardView, type HardAnswer, type Pick, type SpotView } from "./logic";

export interface Me { name: string; owner: boolean; share?: boolean; today: number; total: number; book?: string; practice: { done: number; total: number } }
export interface Helper { email: string; name: string; added_at: string; can_share: number; total: number; today: number; practice: { done: number; total: number }; agreement: { same: number; of: number } }
export interface Hard { card: Card; answers: HardAnswer[]; unsaved?: boolean }
export type Progress = { books: Record<string, Record<string, number>>; left?: Record<string, number>; active?: Record<string, number>; order: string[] };
export type PracticeResult = { ruled: { key: string; ruled: Wording | undefined }[]; note?: string };
/** A check on screen. A practice one carries Raymond's ruling, shown as `result` once it is answered. */
export interface Check { card: Card; practice: { done: number; total: number }; picks: (Pick | undefined)[]; reason: string; ruling?: PracticeResult; result?: PracticeResult }
export type Page = "home" | "check" | "read" | "team" | "progress" | "hard";

export const BOOKS: Record<string, string> = Object.fromEntries(("GEN Genesis|EXO Exodus|LEV Leviticus|NUM Numbers|DEU Deuteronomy|JOS Joshua|JDG Judges|RUT Ruth|1SA 1 Samuel|2SA 2 Samuel|1KI 1 Kings|2KI 2 Kings|1CH 1 Chronicles|2CH 2 Chronicles|EZR Ezra|NEH Nehemiah|EST Esther|JOB Job|PSA Psalms|PRO Proverbs|ECC Ecclesiastes|SNG Song of Solomon|ISA Isaiah|JER Jeremiah|LAM Lamentations|EZK Ezekiel|DAN Daniel|HOS Hosea|JOL Joel|AMO Amos|OBA Obadiah|JON Jonah|MIC Micah|NAM Nahum|HAB Habakkuk|ZEP Zephaniah|HAG Haggai|ZEC Zechariah|MAL Malachi|MAT Matthew|MRK Mark|LUK Luke|JHN John|ACT Acts|ROM Romans|1CO 1 Corinthians|2CO 2 Corinthians|GAL Galatians|EPH Ephesians|PHP Philippians|COL Colossians|1TH 1 Thessalonians|2TH 2 Thessalonians|1TI 1 Timothy|2TI 2 Timothy|TIT Titus|PHM Philemon|HEB Hebrews|JAS James|1PE 1 Peter|2PE 2 Peter|1JN 1 John|2JN 2 John|3JN 3 John|JUD Jude|REV Revelation").split("|").map((s) => [s.slice(0, 3), s.slice(4)]));
export const bookName = (code: string) => BOOKS[code] ?? code;

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (x: number) => x.toLocaleString("en-GB");
const pct = (part: number, whole: number) => (whole ? (100 * part) / whole : 0);
const when = (test: unknown, html: string) => (test ? html : "");
const disabled = (off: boolean) => (off ? " disabled" : "");
const loading = (cls: string) => `<main class="pad ${cls}"><p class="small">Loading…</p></main>`;

const PAGES: Page[] = ["home", "check", "read", "team", "progress", "hard"];
const OWNER_ONLY: Page[] = ["team", "progress", "hard"];
/** The page a location hash asks for; owner pages, or anything unknown, fall back to home for helpers. */
export function pageFor(hash: string, owner: boolean): Page {
  const p = hash.replace(/^#\/?/, "").replace(/^(check|read)\/.*/, "$1") as Page;
  return PAGES.includes(p) && (owner || !OWNER_ONLY.includes(p)) ? p : "home";
}

/** The book a check address names (#/check/JER), if any. */
export const bookIn = (hash: string): string | undefined => /^#\/?check\/([0-9A-Z]{3})$/i.exec(hash)?.[1]?.toUpperCase();

/** Whether the check on screen is stale: none yet, "All done", a practice result, or from another book than the address. */
export const staleCheck = (c: Check | null | undefined, book: string | undefined): boolean =>
  !c || !!c.result || (!!book && !c.card.practice && c.card.book !== book);

/** Whether Next after a practice result should go home to pick a book: practice is over and no book was picked. */
export const practiceOver = (hash: string, p: Me["practice"] | undefined): boolean => !bookIn(hash) && !!p && p.done >= p.total;

/** Whether practice cards are still to come. */
export const practising = (p: Me["practice"] | undefined): boolean => !!p && p.done < p.total;

/** Where to ask for the next real check: in the book the address names, if any. */
export const nextPath = (hash: string): string => { const b = bookIn(hash); return `/api/next${b ? `?book=${b}` : ""}`; };

/** Before signing in works: the name of the site and why it can't go on. */
export const signedOut = (error: string | undefined) => `<main class="pad narrow"><h1 class="t">KJME review</h1><p class="sub">${esc(error)}</p></main>`;

/** A signed-in page: the bar, any error, the body, and any toast. */
export function shell(me: Me, page: Page, s: { hardCount: number; error?: string; toast?: string; switcher?: string }, body: string): string {
  return `${bar(me, page, s.hardCount, s.switcher)}<div class="body${page === "check" ? " with-footer" : ""}">${when(s.error, `<p class="error">${esc(s.error)}</p>`)}${body}</div>${when(s.toast, `<div class="toast">${esc(s.toast)}</div>`)}`;
}

/** The header: the logo, the pages, and on the read page the book and chapter switcher, always in reach. */
export function bar(me: Me, page: Page, hardCount: number, switcher = ""): string {
  const tab = (to: Page, label: string) => `<a href="#/${to}" class="${page === to || (to === "home" && page === "check") ? "on" : ""}">${label}</a>`;
  const owner = me.owner ? `${tab("team", "Team")}${tab("progress", "Progress")}${tab("hard", `Hard cards${when(hardCount, ` ${hardCount}`)}`)}` : "";
  const tabs = `<nav class="tabs">${tab("home", "Checks")}${tab("read", "Read")}${owner}</nav>`;
  return `<header class="bar${switcher ? " reading-bar" : ""}"><a class="mark" href="#/home" aria-label="KJME review, home"></a><b class="name">Review</b>${tabs}${when(switcher, `<span class="rswitch">${switcher}</span>`)}<span class="grow"></span><span class="who">${esc(me.name)}</span></header>`;
}

// ---- a check ----------------------------------------------------------------------------------------------

function spotText(s: SpotView, i: number, pick: Pick | undefined, many: boolean): string {
  const v = shown(s, pick);
  const body = "keep" in v ? `<span class="kjv">${esc(v.keep)}</span>` : `<span class="was">${esc(v.was)}</span> <span class="now">${esc(v.now)}</span>`;
  return `<span class="chg${pick && "unsure" in pick ? " unsure" : ""}">${body}${when(many, `<sup class="num">${i + 1}</sup>`)}</span>`;
}

function verseBlocks(spots: SpotView[], picks: (Pick | undefined)[], under: (i: number) => string): string {
  const many = spots.length > 1;
  return verses(spots).map((v, n) => `<div class="vblock">
      <div class="ref">${esc(v.ref)}</div>
      <p class="verse" data-live="verse-${n}">${v.runs.map((r) => (r.spot === undefined ? esc(r.text) : spotText(spots[r.spot]!, r.spot, picks[r.spot], many))).join("")}</p>
      ${v.spots.map(under).join("")}
    </div>`).join("");
}

const spotHead = (s: SpotView, i: number, many: boolean) => when(many, `<div class="spot-h"><sup class="num">${i + 1}</sup> “${esc(s.kjv)}”</div>`);
const ownOn = (p: Pick | undefined): p is { own: string } => !!p && "own" in p;

/** One choice button. `attrs` says which spot it answers; `value` is the pick it makes. */
function choice(attrs: string, value: Pick, on: boolean, label: string, sub = ""): string {
  return `<button class="opt${on ? " on" : ""}" ${attrs} data-val="${esc(JSON.stringify(value))}"><span class="dot"></span><span class="grow">${label}${sub}</span></button>`;
}

function pickRow(s: SpotView, i: number, pick: Pick | undefined, many: boolean): string {
  const same = (p: Pick) => JSON.stringify(p) === JSON.stringify(pick), at = `data-pick="${i}"`;
  return `<div class="spot">${spotHead(s, i, many)}
    ${s.options.map((o) => choice(at, { w: o.wording }, same({ w: o.wording }), `<span class="w">${esc(o.label)}</span>`, when(o.wording === null, `<br><span class="small">Keep the King James wording</span>`))).join("")}
    ${choice(at, { own: "" }, ownOn(pick), `<span class="small soft">Write my own wording</span>`)}
    ${ownOn(pick) ? `<input class="field" id="own-${i}" data-own="${i}" placeholder="Your wording" value="${esc(pick.own)}" autocomplete="off">` : ""}
    ${choice(at, { unsure: true }, same({ unsure: true }), `<span class="small soft">Not sure</span>`)}
  </div>`;
}

function why(v: CardView): string {
  return when(v.context, `<details class="why"><summary>Why this came up</summary><p>${esc(v.context)}</p></details>`);
}

function progLine(c: Check, today: number): string {
  const label = c.card.practice ? `Practice ${Math.min(c.practice.done + 1, c.practice.total)} of ${c.practice.total}` : `${esc(bookName(c.card.book))} · ${n(today)} answered today`;
  const width = c.card.practice ? pct(c.practice.done, c.practice.total) : Math.min(100, today);
  return `<div class="prog"><span>${label}</span><div class="meter"><i style="width:${width}%"></i></div></div>`;
}

const allDone = (book: string | undefined) => book
  ? `<main class="pad narrow"><h1 class="t">${esc(bookName(book))} is done for now</h1><p class="sub">Nothing in it is waiting for you. Some checks stay open until a second person agrees. Thank you.</p><a class="btn" href="#/home">Pick another book</a></main>`
  : `<main class="pad narrow"><h1 class="t">All done for now</h1><p class="sub">There are no checks waiting for you. Thank you.</p><a class="btn ghost" href="#/home">Home</a></main>`;

/** Above the next check: the one just sent, ready to share. */
const sentRow = (ref: string | undefined) => when(ref, `<div class="sent"><span class="grow">Saved ${esc(ref)}</span><button data-act="share">${SHARE_ICON}Share</button></div>`);

export function check(c: Check | null | undefined, today: number, busy: boolean, book?: string, sent?: string): string {
  if (c === undefined) return loading("narrow");
  if (c === null) return sentRow(sent) + allDone(book);
  const v = c.card.view as CardView;
  if (c.result) return practiceResult(v, c.result, c.picks);
  const ready = !("missing" in answersOf(v.spots, c.picks, ""));
  return `${progLine(c, today)}${sentRow(sent)}
  <main class="pad narrow">
    <div class="title">${esc(v.title)}</div>
    <h2 class="ask">${esc(v.question)}</h2>
    ${why(v)}
    ${verseBlocks(v.spots, c.picks, (i) => pickRow(v.spots[i]!, i, c.picks[i], v.spots.length > 1))}
    ${when(v.settled?.length, `<p class="small settled">Already settled for the whole Bible: ${(v.settled ?? []).map((s) => `${esc(s.from)} → ${esc(s.to)}`).join(", ")}.</p>`)}
    <label class="l" for="reason">Why? <span class="small">(optional)</span></label>
    <textarea class="field" id="reason" data-reason rows="2">${esc(c.reason)}</textarea>
  </main>
  <footer class="answers">
    <div class="row-2"><button class="a unsure" data-act="all-unsure"${disabled(busy)}>Not sure about any</button><button class="a yes" data-act="send" data-live="send"${disabled(!ready || busy)}>Send</button></div>
  </footer>`;
}

export function practiceResult(v: CardView, r: PracticeResult, picks: (Pick | undefined)[]): string {
  const rows = practiceRows(v.spots, r.ruled, picks);
  return `<main class="pad narrow">
    <h1 class="t">How Raymond ruled</h1>
    <div class="title">${esc(v.title)}</div>
    <div class="list">${rows.map((x) => `<div class="li"><span class="grow"><b class="serif">“${esc(x.kjv)}”</b> <span class="small">${esc(x.ref)}</span>
      <small>You: ${esc(x.mine)}. Raymond: ${esc(x.ruled)}.</small></span></div>`).join("")}</div>
    ${when(r.note, `<p class="note">${esc(r.note)}</p>`)}
    <button class="btn wide" data-act="next">Next</button>
  </main>`;
}

// ---- home -------------------------------------------------------------------------------------------------

const FIRST_VISIT = `<p class="sub">You'll see one passage at a time, with the King James words that might change and the wordings on offer. Pick the one that reads naturally and says the same thing.</p>
  <div class="list">
    <div class="li"><span class="pill ok">Keep</span><span class="grow">The King James words are best as they are</span></div>
    <div class="li"><span class="pill new">A new wording</span><span class="grow">Clearer today, same meaning</span></div>
    <div class="li"><span class="pill">Not sure</span><span class="grow">Pass it to someone else. That's fine.</span></div>
  </div>`;

const practiceLine = ({ done, total }: Me["practice"]) =>
  done ? `<p>Practice: ${done} of ${total} done.</p>` : `<p>First, ${total} practice checks to show how this works. After each one you'll see how Raymond ruled it.</p>`;

const OT = new Set(Object.keys(BOOKS).slice(0, 39));
type BookRow = ReturnType<typeof progressRows>[number];

/** Under a book's name: that only others can finish it, or how many people are in it. */
const bookNote = (r: BookRow, people: number) =>
  r.open && !r.left ? "Waiting for someone else" : people ? `${people === 1 ? "1 person" : `${n(people)} people`} this week` : "";

function bookRow(r: BookRow, people: number, here: boolean): string {
  const finished = r.open === 0, note = bookNote(r, people), count = finished ? "Done" : r.done ? `${n(r.done)} of ${n(r.total)}` : n(r.total);
  return `<a class="book${here ? " here" : ""}${finished ? " done" : ""}" href="#/check/${esc(r.book)}"><b>${esc(bookName(r.book))}</b><span class="n">${count}</span>${when(note, `<span class="small people">${note}</span>`)}${when(r.done && !finished, `<span class="meter"><i style="width:${pct(r.done, r.total)}%"></i></span>`)}</a>`;
}

/** Every book with its checks and how many people are in it, and a button to carry on (or start where few are). */
function books(me: Me, progress: Progress | undefined): string {
  if (!progress) return `<p class="small">Loading…</p>`;
  const rows = progressRows(progress.books, progress.order, progress.left), active = progress.active ?? {}, go = homeBook(rows, active, me.book);
  const list = (title: string, part: BookRow[]) => when(part.length, `<div class="sect">${title}</div>${part.map((r) => bookRow(r, active[r.book] ?? 0, r.book === go?.row.book)).join("")}`);
  const done = rows.reduce((a, b) => a + b.done, 0), total = rows.reduce((a, b) => a + b.total, 0);
  return `${go ? `<a class="btn wide" href="#/check/${esc(go.row.book)}">${go.carry ? `Carry on with ${esc(bookName(go.row.book))}<small>${n(go.row.left)} left</small>` : `Start with ${esc(bookName(go.row.book))}`}</a>` : `<p class="sub">${rows.some((r) => r.open) ? "Nothing is waiting for you right now. The checks still open need someone else." : "Every check is done for now."}</p>`}
    ${list("Old Testament", rows.filter((r) => OT.has(r.book)))}${list("New Testament", rows.filter((r) => !OT.has(r.book)))}
    ${when(total, `<p class="small total">All books: ${n(done)} of ${n(total)} checks done.</p>`)}`;
}

export function home(me: Me, progress: Progress | undefined): string {
  const first = me.total === 0 && me.practice.done === 0, p = me.practice, practising = p.done < p.total;
  return `<main class="pad narrow">
    <h1 class="t">${first ? "Welcome" : "Thank you"}, ${esc(me.name)}</h1>
    ${first ? FIRST_VISIT : `<p class="sub">${n(me.today)} answered today, ${n(me.total)} in all.</p>`}
    ${practising ? `${practiceLine(p)}<a class="btn wide" href="#/check">${p.done ? "Go on with practice" : "Start practice"}</a><p class="small total">After practice you'll pick a book.</p>` : books(me, progress)}
  </main>`;
}

// ---- Raymond's pages --------------------------------------------------------------------------------------

function helperRow(h: Helper): string {
  const practice = h.practice.done < h.practice.total ? `${h.practice.done} of ${h.practice.total}` : "Done";
  const agree = h.agreement.of ? `${Math.round(pct(h.agreement.same, h.agreement.of))}% <span class="small">of ${n(h.agreement.of)}</span>` : `<span class="small">none yet</span>`;
  return `<tr>
    <td><span class="who-cell"><span class="av">${esc(h.name.slice(0, 1))}</span><span>${esc(h.name)}<br><span class="small">${esc(h.email)}</span></span></span></td>
    <td class="n">${practice}</td><td class="n">${n(h.total)}</td><td class="n">${n(h.today)}</td><td class="n">${agree}</td>
    <td><button class="switch" role="switch" aria-checked="${!!h.can_share}" aria-label="${esc(h.name)} can share" data-act="sharing" data-email="${esc(h.email)}" data-on="${h.can_share ? "" : "1"}"></button></td>
    <td class="n"><button class="link" data-act="remove" data-email="${esc(h.email)}" data-name="${esc(h.name)}">Remove</button></td>
  </tr>`;
}

export interface Applicant { email: string; name: string; profile: string; asked_at: string }

/** People who asked on kjmebible.com to review. Shown only while someone is waiting. */
function asked(list: Applicant[] | undefined, busy: boolean): string {
  if (!list?.length) return "";
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "profile"; } };
  return `<h2 class="t2">Asked to join <span class="small">${n(list.length)}</span></h2><div class="scroll"><table>${list.map((a) => `<tr>
    <td><span class="who-cell"><span class="av">${esc(a.name.slice(0, 1))}</span><span>${esc(a.name)}<br><span class="small">${esc(a.email)}</span></span></span></td>
    <td><a href="${esc(a.profile)}" target="_blank" rel="noopener noreferrer nofollow">${esc(host(a.profile))}</a></td>
    <td class="n small">${esc(a.asked_at.slice(0, 10))}</td>
    <td class="n"><button class="btn small-btn" data-act="accept" data-email="${esc(a.email)}"${disabled(busy)}>Add as helper</button>
      <button class="link" data-act="dismiss" data-email="${esc(a.email)}" data-name="${esc(a.name)}">Dismiss</button></td>
  </tr>`).join("")}</table></div>`;
}

export function teamPage(team: Helper[] | undefined, busy: boolean, applicants?: Applicant[]): string {
  const table = !team ? `<p class="small">Loading…</p>` : !team.length ? `<p>No helpers yet.</p>` : `<div class="scroll"><table>
    <tr><th>Helper</th><th>Practice</th><th>Answered</th><th>Today</th><th>Matched the final answer</th><th>Can share</th><th></th></tr>${team.map(helperRow).join("")}</table></div>`;
  return `<main class="pad wide">
    <form class="add" data-form="add">
      <label><span class="l">Name</span><input class="field" name="name" required autocomplete="off"></label>
      <label><span class="l">Email</span><input class="field" name="email" type="email" required autocomplete="off"></label>
      <button class="btn" type="submit"${disabled(busy)}>Add helper</button>
    </form>
    <p class="small">They can sign in with that email straight away. Adding someone copies a message you can paste to them.</p>
    ${asked(applicants, busy)}
    ${applicants?.length ? `<h2 class="t2">Helpers</h2>` : ""}
    ${table}
  </main>`;
}

export function progressPage(progress: Progress | undefined): string {
  if (!progress) return loading("wide");
  const rows = progressRows(progress.books, progress.order);
  const sum = (k: "done" | "total" | "hard") => rows.reduce((a, r) => a + r[k], 0);
  const table = rows.length ? `<div class="scroll"><table><tr><th>Book</th><th class="meter-col">Checks decided</th><th>Open</th><th>Hard</th></tr>
    ${rows.map((r) => `<tr><td>${esc(bookName(r.book))}</td><td><div class="meter"><i style="width:${pct(r.done, r.total)}%"></i></div><span class="small">${n(r.done)} of ${n(r.total)}</span></td><td class="n">${n(r.open)}</td><td class="n">${n(r.hard)}</td></tr>`).join("")}
  </table></div>` : `<p>No checks uploaded yet.</p>`;
  return `<main class="pad wide">
    <div class="stats">
      <div class="card"><div class="big">${n(sum("done"))}<small>of ${n(sum("total"))}</small></div><div class="small">Checks decided</div></div>
      <div class="card"><div class="big">${n(sum("hard"))}</div><div class="small">Hard cards for you</div></div>
    </div>
    ${table}
  </main>`;
}

/** Whether every spot on a hard card has a wording to rule. */
export const hardReady = (spots: SpotView[], picks: Record<string, Pick>) =>
  spots.every((s) => { const p = picks[s.key]; return !!p && !("unsure" in p) && !(ownOn(p) && !p.own.trim()); });

function hardRow(s: SpotView, i: number, h: Hard, pick: Pick | undefined, many: boolean): string {
  const { choices, unsure } = hardChoices(s, h.card.spots.find((x) => x.key === s.key)?.judge, h.answers);
  const at = `data-key="${esc(s.key)}"`;
  const voters = (c: (typeof choices)[number]) => c.by.map((b) => `<br><span class="small"><b>${esc(b.name)}</b>${b.reason ? `: ${esc(b.reason)}` : ""}</span>`).join("");
  const notSure = h.answers.filter((a) => a.spot === s.key && "unsure" in a.value && a.reason);
  return `<div class="spot">${spotHead(s, i, many)}
    ${choices.map((c) => choice(at, { w: c.wording }, !!pick && "w" in pick && pick.w === c.wording, `<span class="w">${esc(c.label)}</span>`, voters(c))).join("")}
    ${choice(at, { own: "" }, ownOn(pick), `<span class="small soft">Other wording</span>`)}
    ${ownOn(pick) ? `<input class="field" id="hown-${i}" data-hown="${esc(s.key)}" placeholder="Wording" value="${esc(pick.own)}" autocomplete="off">` : ""}
    ${when(unsure.length, `<p class="small">Not sure: ${esc(unsure.join(", "))}</p>`)}
    ${notSure.map((a) => `<p class="small"><b>${esc(a.name)}</b>: ${esc(a.reason)}</p>`).join("")}
  </div>`;
}

function hardList(list: Hard[], at: Hard): string {
  return `<nav class="side">${list.map((h) => {
    const v = h.card.view as CardView;
    return `<button class="li${h === at ? " on" : ""}" data-hard="${esc(h.card.id)}"><span class="grow"><b class="serif">${esc(v.spots.map((s) => `“${s.kjv}”`).join(", "))}</b><small>${esc(v.title)}</small></span></button>`;
  }).join("")}</nav>`;
}

export function hardPage(list: Hard[] | undefined, atId: string | undefined, picks: Record<string, Pick>, busy: boolean): string {
  if (!list) return loading("wide");
  if (!list.length) return `<main class="pad wide"><h1 class="t">No hard cards</h1><p class="sub">Every check so far was settled by the judge and the helpers.</p></main>`;
  const at = list.find((h) => h.card.id === atId) ?? list[0]!, v = at.card.view as CardView;
  return `<div class="split">${hardList(list, at)}
    <main class="pad">
      <div class="title">${esc(v.title)}</div>
      <h2 class="ask">${esc(v.question)}</h2>
      ${when(at.unsaved, `<p class="error flat">The team decided this, but the Mac couldn't fit the wording into the text. Rule it in the viewer; the card closes on the next sync.</p>`)}
      ${why(v)}
      ${verseBlocks(v.spots, v.spots.map((s) => picks[s.key]), (i) => hardRow(v.spots[i]!, i, at, picks[v.spots[i]!.key], v.spots.length > 1))}
      ${at.unsaved ? "" : `<button class="btn" data-act="rule" data-live="rule" data-card="${esc(at.card.id)}"${disabled(!hardReady(v.spots, picks) || busy)}>Rule</button>`}
    </main>
  </div>`;
}
