// kjmebible.com: one finished book at a time, every change marked. On a phone the controls sit in a dock and
// open as bottom sheets; from 900px the views sit in the bar and every change is listed in a rail.
import { esc, inTab, itemsOf, KIND, numberMark, runs, TIERS, tone, type Book, type Item, type Tab, type View } from "./model";
import { changeSubject } from "./share/change";
import { openShare, SHARE_ICON } from "./share/sheet";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const wideMq = matchMedia("(min-width: 900px)");
const smooth = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

const VIEWS: Record<View, { wide: string; phone: string; about: string }> = {
  track: { wide: "Track changes", phone: "Tracked", about: "Old and new words in the text" },
  read: { wide: "Edited", phone: "Edited", about: "Just the updated text" },
  split: { wide: "Side by side", phone: "Compare", about: "KJV over KJME, verse by verse" },
  kjv: { wide: "Original", phone: "KJV", about: "The 1769 text as it stands" },
};
type Sheet = "detail" | "list" | "view" | "book" | null;

let books: { code: string; name: string }[] = [];
let book: Book, items: Item[] = [], byId = new Map<string, Item>(), chapters: number[] = [];
let view: View = (localStorage.getItem("kjme-view") as View) in VIEWS ? (localStorage.getItem("kjme-view") as View) : "track";
let tab: Tab = "all", active: string | null = null, sheet: Sheet = null;
const wide = () => wideMq.matches;
const ref = (vi: number) => `${book.verses[vi]![0]}:${book.verses[vi]![1]}`;
const list = () => items.filter((i) => inTab(i, tab));
const count = (t: Tab) => items.filter((i) => inTab(i, t)).length;

// ---- the text ---------------------------------------------------------------------------------------------

type R = (vi: number, rs: Parameters<typeof runs>[2], as: Parameters<typeof runs>[3]) => string;
const chHead = (n: number) => `<h3 class="ch" id="ch${n}">Chapter ${n}</h3>`;

/** Wide compare: KJV and KJME in two columns. */
function splitWide(R: R, cls: (vi: number) => string): string {
  let out = `<div class="shead"><span></span><span>KJV 1769</span><span>KJME</span></div>`, ch = 0;
  book.verses.forEach((v, vi) => {
    if (v[0] !== ch) out += chHead(v[0]);
    ch = v[0];
    out += `<div class="${cls(vi)} srow" id="v${vi}"><span class="vn">${v[1]}</span><div class="sk">${R(vi, v[3], "old")}</div><div class="se">${R(vi, v[2], "read")}</div></div>`;
  });
  return out;
}

/** Phone compare: the KJV line over the KJME line, only where they differ. */
function splitPhone(R: R, cls: (vi: number) => string): string {
  let out = "", ch = 0;
  book.verses.forEach((v, vi) => {
    if (v[0] !== ch) out += chHead(v[0]);
    ch = v[0];
    const vn = `<sup class="vn">${v[1]}</sup>`;
    out += Object.keys(v[5]).length
      ? `<div class="${cls(vi)} cv" id="v${vi}"><p class="k">${vn}<span class="lab">KJV</span>${R(vi, v[3], "old")}</p><p class="e"><span class="lab">KJME</span>${R(vi, v[2], "read")}</p></div>`
      : `<div class="${cls(vi)} cv" id="v${vi}"><p class="e">${vn}${R(vi, v[2], "read")}</p></div>`;
  });
  return out;
}

const FIELD = { track: 4, kjv: 3, read: 2, split: 2 } as const;
const AS = { track: "track", kjv: "kjv", read: "read", split: "read" } as const;

/** Paragraphs follow the passages the text was worked in, as in the review viewer. */
const opener = (first: boolean, newCh: number) => `${first ? "" : "</p>"}${newCh ? chHead(newCh) : ""}<p class="para">`;

function paras(R: R, cls: (vi: number) => string): string {
  let out = "", ch = 0, batch = "";
  book.verses.forEach((v, vi) => {
    const newCh = v[0] !== ch ? v[0] : 0;
    out += newCh || v[6] !== batch ? opener(!out, newCh) : " ";
    ch = v[0]; batch = v[6];
    out += `<span class="${cls(vi)}" id="v${vi}"><sup class="vn">${v[1]}</sup>${R(vi, v[FIELD[view]], AS[view])}</span>`;
  });
  return out + "</p>";
}

function body(): string {
  const lit = active ? Number(active.split("|")[0]) : -1;
  const R: R = (vi, rs, as) => runs(byId, vi, rs, as, active);
  const cls = (vi: number) => `v${vi === lit ? " lit" : ""}`;
  if (view !== "split") return paras(R, cls);
  return wide() ? splitWide(R, cls) : splitPhone(R, cls);
}

function drawText(): void {
  $("doc").className = `doc${view === "split" && wide() ? " wide" : ""}${active ? " focusing" : ""}`;
  $("text").innerHTML = `<h2 class="bk">${esc(book.name)}</h2>${body()}`;
}

// ---- the rail (wide) and the dock (phone) -------------------------------------------------------------------

const CHEVRON = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg>`;
const SHARE = `<button class="share" data-share>${SHARE_ICON}Share</button>`;
const DOTS = `<span class="dots" aria-hidden="true"><i class="t-meaning"></i><i class="t-words"></i><i class="t-forms"></i></span>`;

/** Wide: the view is one menu in the bar, and the list of changes opens beside the text on request. */
function drawSeg(): void {
  $("viewTop").innerHTML = `${VIEWS[view].wide}${CHEVRON}`;
  $("railBtn").innerHTML = `${DOTS}${items.length} changes`;
  $("railBtn").setAttribute("aria-pressed", String(railOpen));
}

let railOpen = localStorage.getItem("kjme-rail") === "open";
function setRail(open: boolean): void {
  railOpen = open; localStorage.setItem("kjme-rail", open ? "open" : "closed");
  document.body.classList.toggle("rail-open", open);
  if (!open && active) { active = null; drawText(); }
  drawSeg(); drawRail();
}

function drawRail(): void {
  if (!wide() || !railOpen) { $("side").innerHTML = ""; return; }
  const mark = (vi: number, which: 2 | 3, k: string) => book.verses[vi]![which].map(([t, c, rk, m]) => m ? "" : rk === k ? `<mark>${esc(t)}</mark>` : c === "it" ? `<i>${esc(t)}</i>` : esc(t)).join("");
  $("side").innerHTML = `<div class="sh2"><h2>${items.length} changes</h2>
    <div class="tabs">${(Object.keys(TIERS) as Tab[]).map((t) => `<button aria-pressed="${t === tab}" data-tab="${t}" class="${tone(t)}">${t === "all" ? "" : "<i></i>"}${TIERS[t]}<span>${count(t)}</span></button>`).join("")}</div></div>
    <div class="list">${list().map((i) => `<div class="item ${tone(i.tier)}${active === i.id ? " on" : ""}" id="i-${i.id.replace("|", "-")}">
      <button data-k="${i.id}" aria-expanded="${active === i.id}"><span class="from">${esc(i.from)}</span><span class="arr">→</span><span class="to">${esc(i.to)}</span><span class="ref">${ref(i.vi)}</span></button>
      ${active === i.id ? `<div class="det"><span class="kind">${KIND[i.cat] ?? i.cat}</span><p>${esc(i.why)}</p>
        <div class="pair old"><span class="lab">KJV</span>${mark(i.vi, 3, i.k)}</div><div class="pair"><span class="lab">KJME</span>${mark(i.vi, 2, i.k)}</div>${SHARE}</div>` : ""}</div>`).join("")}</div>`;
}

function drawDock(): void {
  $("viewBtn").innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h7"/></svg>${VIEWS[view].phone}`;
  $("listBtn").innerHTML = `${DOTS}${items.length} changes`;
}

// ---- sheets -----------------------------------------------------------------------------------------------

/** The chapter being read: the last heading that has passed under the bar. */
const above = (n: number) => (document.getElementById("ch" + n)?.getBoundingClientRect().top ?? Infinity) < 140;
const curCh = () => chapters.filter(above).at(-1) ?? chapters[0] ?? 1;

function detailSheet(): string {
  if (!active) return "";
  const l = list(), i = byId.get(active)!, at = l.findIndex((x) => x.id === active);
  return `<div class="dh ${tone(i.tier)}"><span class="kind" id="sheetTitle">${KIND[i.cat] ?? i.cat}</span><span class="ref">${esc(book.name)} ${ref(i.vi)}</span></div>
    <p class="swap"><del>${esc(i.from)}</del><span class="arr">→</span>${esc(i.to)}${numberMark(i.cat)}</p>
    <p class="why">${esc(i.why)}</p>
    ${SHARE}
    ${stepper(at, l.length)}`;
}

const stepper = (at: number, n: number) =>
  `<div class="step"><button data-step="-1"${at <= 0 ? " disabled" : ""}>Previous</button><span>${at + 1} of ${n}</span><button data-step="1"${at >= n - 1 ? " disabled" : ""}>Next</button></div>`;

const chip = (t: Tab) => `<button aria-pressed="${t === tab}" data-tab="${t}" class="${tone(t)}">${t === "all" ? TIERS[t] : `<i></i>${TIERS[t]}<span>${count(t)}</span>`}</button>`;

const listSheet = () => `<p class="sh" id="sheetTitle">${items.length} changes in ${esc(book.name)}</p>
  <div class="chips">${(Object.keys(TIERS) as Tab[]).map(chip).join("")}</div>
  ${list().map((i) => `<button class="row ${tone(i.tier)}" data-go="${i.id}"><span class="dot"></span><del>${esc(i.from)}</del><span class="arr">→</span><b>${esc(i.to)}</b><span class="ref">${ref(i.vi)}</span></button>`).join("")}`;

const viewSheet = () => `<p class="sh" id="sheetTitle">Show the text as</p>${(Object.keys(VIEWS) as View[]).map((k) => `<button class="opt" data-view="${k}" aria-pressed="${k === view}"><span><b>${wide() ? VIEWS[k].wide : VIEWS[k].phone}</b><small>${VIEWS[k].about}</small></span>${k === view ? '<span class="tick" aria-hidden="true">✓</span>' : ""}</button>`).join("")}`;

function bookSheet(): string {
  const now = curCh(), grid = `<div class="chgrid">${chapters.map((c) => `<button data-ch="${c}" class="${c === now ? "on" : ""}" aria-label="Chapter ${c}">${c}</button>`).join("")}</div>`;
  return `<p class="sh" id="sheetTitle">Go to</p>${books.map((bk) => `<p class="bkname">${esc(bk.name)}</p>${bk.code === book.code ? grid : ""}`).join("")}
    <p class="soon">More books open here as they're finished.</p>`;
}

const SHEETS: Record<NonNullable<Sheet>, () => string> = { detail: detailSheet, list: listSheet, view: viewSheet, book: bookSheet };

function drawSheet(): void {
  if (sheet) $("sbody").innerHTML = SHEETS[sheet]();
}

/** Wide, the view menu drops from its own button; the book menu from the title. */
function anchor(kind: Sheet): void {
  const x = kind === "view" && wide() ? Math.min($("viewTop").getBoundingClientRect().left, innerWidth - 336) : 60;
  $("sheet").style.setProperty("--sheet-x", `${x}px`);
}

function setSheet(kind: Sheet): void {
  sheet = kind;
  drawSheet();
  const open = !!kind;
  $("sheet").classList.toggle("open", open);
  $("scrim").classList.toggle("on", open && kind !== "detail");
  $("dock").classList.toggle("away", open);
  $("where").setAttribute("aria-expanded", String(kind === "book"));
  $("viewTop").setAttribute("aria-expanded", String(kind === "view"));
  anchor(kind);
  if (open) { $("sbody").scrollTop = 0; if (kind !== "detail") $("sbody").focus({ preventScroll: true }); }
}

function close(): void {
  const had = active;
  active = null; setSheet(null);
  if (had) { drawText(); drawRail(); }
}

/** Phone: opens one change in the sheet, keeping its verse in view above it. */
/** An opened change stays visible: if the list is filtered away from it, show every change. */
function reveal(): Item | undefined {
  const it = active ? byId.get(active) : undefined;
  if (it && !inTab(it, tab)) tab = "all";
  return it;
}

function show(id: string): void {
  active = id;
  const it = reveal();
  drawText(); setSheet("detail");
  requestAnimationFrame(() => {
    const el = document.querySelector(".u.on") ?? document.getElementById("v" + it?.vi);
    if (!el) return;
    const room = innerHeight - $("sheet").offsetHeight, y = el.getBoundingClientRect().top + scrollY;
    scrollTo({ top: Math.max(0, y - Math.max(90, room * 0.4)), behavior: smooth() });
  });
}

/** Wide: opens one change in the rail and lights it in the text. */
function pick(id: string, from: "text" | "rail"): void {
  if (!railOpen) { setRail(true); active = null; }
  active = active === id ? null : id;
  reveal(); drawText(); drawRail();
  if (active) bringIntoView(active, from);
}

/** Picked in the rail: scroll the text to it. Picked in the text: scroll the rail to it. */
function bringIntoView(id: string, from: "text" | "rail"): void {
  const el = from === "rail" ? document.querySelector(`.u[data-k="${id}"]`) : document.getElementById("i-" + id.replace("|", "-"));
  el?.scrollIntoView({ block: from === "rail" ? "center" : "nearest", behavior: smooth() });
}

function shareActive(): void {
  const i = active ? byId.get(active) : undefined;
  if (i) openShare(`${book.name} ${ref(i.vi)}`, [changeSubject(book, i)]);
}

function step(d: number): void {
  const l = list(), at = l.findIndex((x) => x.id === active), n = l[Math.max(0, Math.min(l.length - 1, at + d))];
  if (!n) return;
  if (wide()) { active = null; pick(n.id, "rail"); } else show(n.id);
}

function setView(v: View): void {
  view = v; localStorage.setItem("kjme-view", v);
  drawSeg(); drawDock(); drawText();
}

// ---- become a reviewer ------------------------------------------------------------------------------------

const join = $<HTMLDialogElement & HTMLElement>("join"), form = $<HTMLFormElement>("joinForm");
function openJoin(): void {
  if (sheet) close();
  how.close();
  form.hidden = false; $("joinDone").hidden = true; $("joinErr").textContent = "";
  join.showModal();
}
const CHECKS: [field: string, ok: (v: string) => boolean, say: string][] = [
  ["name", Boolean, "Add your name."],
  ["email", (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "That email doesn't look right."],
  ["profile", Boolean, "Add a link to your Facebook or LinkedIn profile."],
];
/** What's missing from the form, in the words the server would use. Empty when it can go. */
const missing = (d: Record<string, string>) => CHECKS.find(([f, ok]) => !ok((d[f] ?? "").trim()))?.[2] ?? "";

async function sendJoin(data: Record<string, string>): Promise<void> {
  const r = await fetch("/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  const body = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(body.error ?? "That didn't send. Try again in a moment.");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
  const err = $("joinErr"), send = $<HTMLButtonElement>("joinSend");
  err.textContent = missing(data);
  if (err.textContent) return;
  send.disabled = true; send.textContent = "Sending…";
  try {
    await sendJoin(data);
    $("joinName").textContent = `, ${data.name!.trim().split(/\s+/)[0]}`;
    form.hidden = true; $("joinDone").hidden = false; form.reset();
  } catch (x) {
    err.textContent = x instanceof TypeError ? "You seem to be offline. Try again in a moment." : (x as Error).message;
  } finally { send.disabled = false; send.textContent = "Send request"; }
});
const how = $<HTMLDialogElement & HTMLElement>("how");
function openHow(): void {
  if (sheet) close();
  how.showModal();
}
// A tap on the backdrop or a Close button closes the dialog it is in.
for (const d of [join, how]) d.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t === d || t.closest("[data-close]")) d.close();
});

// ---- the intro ----------------------------------------------------------------------------------------------

/** The opening verse as the 1769 text, both, or today's wording. */
function flip(as: string): void {
  $("inHero").className = `in-hero ${as === "track" ? "" : as}`;
  for (const b of $("flip").querySelectorAll<HTMLElement>("[data-flip]")) b.setAttribute("aria-pressed", String(b.dataset.flip === as));
}
// It opens as the 1769 text, then the change appears once.
setTimeout(() => flip("track"), smooth() === "smooth" ? 900 : 0);

// ---- theme: light unless dark was chosen here --------------------------------------------------------------

function setTheme(dark: boolean): void {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("kjme-theme", dark ? "dark" : "light");
  paintTheme();
}
function paintTheme(): void {
  const dark = document.documentElement.dataset.theme === "dark";
  $("themeColor").setAttribute("content", dark ? "#1e1f21" : "#ffffff");
  const b = document.querySelector<HTMLElement>("[data-theme-toggle]")!;
  b.setAttribute("aria-pressed", String(dark));
}
paintTheme();
document.body.classList.toggle("rail-open", railOpen);

// ---- events -----------------------------------------------------------------------------------------------

function toggleSheet(k: Sheet): void {
  if (sheet === k) { close(); return; }
  if (active) { active = null; drawText(); drawRail(); }
  setSheet(k);
}

/** What a tap does, by the nearest element carrying one of these attributes. First match wins. */
const CLICKS: [selector: string, act: (el: HTMLElement) => void][] = [
  ["[data-join]", openJoin],
  ["[data-how]", openHow],
  ["dialog", () => {}],
  ["[data-share]", shareActive],
  ["[data-flip]", (el) => flip(el.dataset.flip!)],
  ["[data-theme-toggle]", () => setTheme(document.documentElement.dataset.theme !== "dark")],
  ["[data-rail]", () => setRail(!railOpen)],
  ["[data-read]", () => $("text").scrollIntoView({ behavior: smooth() })],
  ["[data-k]", (el) => (wide() ? pick(el.dataset.k!, el.closest("#side") ? "rail" : "text") : show(el.dataset.k!))],
  ["[data-go]", (el) => { setSheet(null); setTimeout(() => show(el.dataset.go!), 200); }],
  ["[data-step]", (el) => step(Number(el.dataset.step))],
  ["[data-tab]", (el) => { tab = el.dataset.tab as Tab; if (wide()) drawRail(); else drawSheet(); }],
  ["[data-view]", (el) => { setView(el.dataset.view as View); if (sheet) close(); }],
  ["[data-ch]", (el) => { close(); document.getElementById("ch" + el.dataset.ch)?.scrollIntoView({ behavior: smooth() }); }],
  ["[data-open]", (el) => toggleSheet(el.dataset.open as Sheet)],
];

function tap(t: HTMLElement): boolean {
  for (const [sel, act] of CLICKS) {
    const el = t.closest<HTMLElement>(sel);
    if (el) { act(el); return true; }
  }
  return false;
}

document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (!tap(t) && sheet && !t.closest("#sheet")) close();
});

const KEYS: Record<string, number> = { j: 1, k: -1 };
const typing = (e: KeyboardEvent) => !!document.querySelector("dialog[open]") || (e.target instanceof Element && !!e.target.closest("input,textarea"));
const chord = (e: KeyboardEvent) => e.metaKey || e.ctrlKey || e.altKey;
const stepKey = (e: KeyboardEvent) => (book && !chord(e) ? KEYS[e.key] : undefined);
addEventListener("keydown", (e: KeyboardEvent) => {
  if (typing(e)) return;
  if (e.key === "Escape") { close(); return; }
  const d = stepKey(e);
  if (!d) return;
  e.preventDefault(); step(d);
});

// The dock slides away while reading down and comes back on the way up; the title becomes the chapter.
let lastY = 0;
const title = (y: number) => (y > 160 && !wide() ? `${book.name} ${curCh()}` : book.name);
addEventListener("scroll", () => {
  const y = scrollY;
  $("bar").classList.toggle("scrolled", y > 4);
  if (book) $("whereTxt").textContent = title(y);
  dock(y);
}, { passive: true });

function dock(y: number): void {
  if (!sheet) $("dock").classList.toggle("away", y > lastY + 4 && y > 200);
  if (Math.abs(y - lastY) > 4) lastY = y;
}

// Drag a sheet down to close it.
let dragY: number | null = null;
const grab = $("grab"), sheetEl = $("sheet");
grab.addEventListener("pointerdown", (e) => { dragY = e.clientY; sheetEl.classList.add("drag"); grab.setPointerCapture(e.pointerId); });
grab.addEventListener("pointermove", (e) => { if (dragY !== null) sheetEl.style.transform = `translateY(${Math.max(0, e.clientY - dragY)}px)`; });
const endDrag = (e: PointerEvent) => {
  if (dragY === null) return;
  const d = e.clientY - dragY; dragY = null; sheetEl.classList.remove("drag"); sheetEl.style.transform = "";
  if (d > 70) close();
};
grab.addEventListener("pointerup", endDrag); grab.addEventListener("pointercancel", endDrag);

wideMq.addEventListener("change", () => { if (sheet && sheet !== "book") close(); drawText(); drawRail(); });

// ---- start ------------------------------------------------------------------------------------------------

async function start(): Promise<void> {
  try {
    books = (await (await fetch("/data/books.json")).json()) as typeof books;
    book = (await (await fetch(`/data/${pickCode()}.json`)).json()) as Book;
  } catch {
    $("text").innerHTML = `<p class="loading">The text didn't load. Check your connection and reload the page.</p>`;
    return;
  }
  items = itemsOf(book); byId = new Map(items.map((i) => [i.id, i])); chapters = [...new Set(book.verses.map((v) => v[0]))];
  document.title = `${book.name} · King James Margin Edition`;
  $("whereTxt").textContent = book.name;
  drawSeg(); drawDock(); drawText(); drawRail();
  deepLink();
}

/** ?book=PHP picks a book; otherwise the first. */
function pickCode(): string {
  const want = new URLSearchParams(location.search).get("book")?.toUpperCase();
  return books.find((b) => b.code === want)?.code ?? books[0]!.code;
}

/** A link like #2:5 opens at that verse. */
function deepLink(): void {
  const m = /^#(\d+):(\d+)$/.exec(location.hash);
  if (m) document.getElementById("v" + book.verses.findIndex((v) => v[0] === +m[1]! && v[1] === +m[2]!))?.scrollIntoView();
}
void start();
