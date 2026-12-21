// The review team's screen: helpers answer one check at a time; Raymond also gets Team, Progress and Hard cards.
// Plain DOM: each page is an HTML string from views.ts, rendered into #app from `state`; clicks are routed by their
// data attributes to small handlers. Anything with a decision in it lives in logic.ts or views.ts, where it is tested.
import "./app.css";
import { openShare } from "../../site/web/share/sheet";
import type { Card } from "../src/types";
import { answersOf, draftOf, emptyPicks, failMessage, keepTyped, ruling, shuffleSpots, type CardView, type Pick } from "./logic";
import { sentCheck } from "./share";
import { answerBody, closeIn, findRef, keyAction, openAt, openPicker, placeIn, readHash, readPage, readSwitch, sameChapter, saveButton, saved as savedIn, saveOf, pickerScroll, scrollFor, startPlace, toggleBookIn, type Books, type Place, type Reading, type ReadSpot } from "./read";
import { bookIn, bookName, check, nextPath, practiceOver, practising, staleCheck, hardPage, home, pageFor, progressPage, shell, signedOut, teamPage, type Applicant, type Check, type Hard, type Helper, type Me, type Page, type PracticeResult, type Progress } from "./views";

/** A failed request, with its status: 409 means the check changed while it was open. */
class ApiError extends Error { constructor(message: string, readonly status: number) { super(message); } }

async function reach(path: string, init: RequestInit): Promise<Response> {
  try { return await fetch(path, { ...init, credentials: "same-origin", redirect: "manual" }); }
  catch { throw new ApiError("Couldn't reach the site. Check your connection and try again.", 0); }
}

const initOf = (method: string, body?: unknown): RequestInit =>
  body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await reach(path, initOf(method, body));
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  const m = failMessage(r, data.error);
  if (m) throw new ApiError(m, r.status);
  return data;
}

// ---- drafts: a helper's picks survive a reload (after a sign-in runs out, say) until they are sent --------------

const draftKey = (id: string) => `kjme-draft:${id}`;
function saveDraft(): void {
  const c = state.check;
  if (c && !c.result) try { sessionStorage.setItem(draftKey(c.card.id), JSON.stringify({ picks: c.picks, reason: c.reason })); } catch { /* storage full or off */ }
}
function draftFor(id: string, spots: number): ReturnType<typeof draftOf> {
  try { return draftOf(sessionStorage.getItem(draftKey(id)), spots); } catch { return null; }
}
const dropDraft = (id: string) => { try { sessionStorage.removeItem(draftKey(id)); } catch { /* storage off */ } };

const state: {
  me?: Me; error?: string; toast?: string; busy: boolean;
  check?: Check | null; practice?: Practice[]; team?: Helper[]; applicants?: Applicant[]; progress?: Progress; hard?: Hard[]; hardAt?: string; hardPicks: Record<string, Pick>;
  /** The check just sent, ready to share. */
  sent?: ReturnType<typeof sentCheck>;
  read: Reading;
} = { busy: false, hardPicks: {}, read: { place: { book: "GEN", ch: 1 }, reason: "" } };

const page = (): Page => pageFor(location.hash, state.me?.owner === true);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const app = document.getElementById("app")!;

const BODIES: Record<Page, () => string> = {
  home: () => home(state.me!, state.progress),
  check: () => check(state.check, state.me?.today ?? 0, state.busy, bookIn(location.hash), state.sent?.title),
  team: () => teamPage(state.team, state.busy, state.applicants),
  read: () => (readGated() ? READ_GATE : readPage(state.read)),
  progress: () => progressPage(state.progress),
  hard: () => hardPage(state.hard, state.hardAt, state.hardPicks, state.busy),
};

const html = () => (state.me ? signedIn(state.me) : signedOut(state.error));
const hardCount = () => state.hard?.length ?? 0;
const switcherFor = (p: Page) => (p === "read" && !readGated() ? readSwitch(state.read) : undefined);
function signedIn(me: Me): string {
  const p = page();
  return shell(me, p, { hardCount: hardCount(), error: state.error, toast: state.toast, switcher: switcherFor(p) }, BODIES[p]());
}

type Caret = { id: string; from: number | null; to: number | null };
function focused(): Caret | null {
  const a = document.activeElement;
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement ? { id: a.id, from: a.selectionStart, to: a.selectionEnd } : null;
}
function restore(c: Caret): void {
  const el = document.getElementById(c.id) as HTMLInputElement | null;
  el?.focus();
  el?.setSelectionRange(c.from, c.to);
}

/** Re-renders, keeping the cursor where it was if the focused field is still there. */
function render(): void {
  const caret = focused();
  app.innerHTML = html();
  if (caret?.id) restore(caret);
}

/**
 * Updates only the parts marked data-live (the verse preview, Send and Rule), or just the ones named, so a field being
 * typed in is left alone.
 */
function refresh(only?: string[]): void {
  const fresh = document.createElement("div");
  fresh.innerHTML = html();
  for (const el of fresh.querySelectorAll<HTMLElement>("[data-live]")) {
    if (!only || only.includes(el.dataset.live!)) app.querySelector(`[data-live="${el.dataset.live}"]`)?.replaceWith(el);
  }
}

/** Runs one request at a time, showing its error if it fails. */
async function run(task: () => Promise<void>): Promise<void> {
  if (state.busy) return;
  state.busy = true; state.error = undefined; render();
  try { await task(); } catch (e) { state.error = message(e); }
  state.busy = false; render();
}

function toast(msg: string): void {
  state.toast = msg; render();
  setTimeout(() => { if (state.toast === msg) { state.toast = undefined; render(); } }, 2200);
}

// ---- loading ----------------------------------------------------------------------------------------------

const loadMe = async () => { state.me = await api<Me>("GET", `/api/me?tz=${new Date().getTimezoneOffset()}`); };
const loadProgress = async () => { state.progress = await api<Progress>("GET", "/api/progress"); };
const loadHard = async () => { state.hard = (await api<{ cards: Hard[] }>("GET", "/api/hard")).cards; };
const loadTeam = async () => {
  const [t, a] = await Promise.all([api<{ helpers: Helper[] }>("GET", "/api/team"), api<{ applicants: Applicant[] }>("GET", "/api/applicants")]);
  state.team = t.helpers; state.applicants = a.applicants;
};

type Next = { card: Card | null; practice?: { done: number; total: number } };
/** A practice card with Raymond's ruling, fetched with the rest so practice steps on without asking the server. */
type Practice = { card: Card } & PracticeResult;

/** A check from the server, its options in the card's own order and any unsent draft put back. */
function checkOf(r: Next): Check | null {
  if (!r.card) return null;
  const spots = shuffleSpots(r.card.view as CardView, r.card.id);
  return { card: r.card, practice: r.practice ?? { done: 0, total: 0 }, ...(draftFor(r.card.id, spots) ?? emptyPicks(spots)) };
}

/** The next practice card, from the set fetched once; none once they run out. */
async function practiceCheck(p: Me["practice"]): Promise<Check | null> {
  state.practice ??= (await api<{ cards: Practice[] }>("GET", "/api/practice")).cards;
  const q = state.practice.shift();
  return q ? { ...checkOf({ card: q.card, practice: p })!, ruling: { ruled: q.ruled, note: q.note } } : null;
}

const realCheck = async () => checkOf(await api<Next>("GET", nextPath(location.hash)));

async function loadCheck(): Promise<void> {
  state.check = undefined; render();
  const p = state.me?.practice;
  state.check = (practising(p) ? await practiceCheck(p!) : null) ?? (await realCheck());
  scrollTo(0, 0);
}

const LOADS: Record<Page, () => Promise<void>> = {
  home: async () => { await Promise.all([loadMe(), loadProgress()]); },
  // After "All done" too, so cards uploaded since then show up.
  check: async () => { if (staleCheck(state.check, bookIn(location.hash))) await loadCheck(); },
  read: () => (readGated() ? Promise.resolve() : loadRead()),
  team: loadTeam,
  progress: loadProgress,
  hard: loadHard,
};

// ---- reading a chapter ------------------------------------------------------------------------------------

/** Helpers read once practice is done, so they have seen how Raymond rules before answering in the text. */
const readGated = () => !state.me?.owner && practising(state.me?.practice);
const READ_GATE = `<main class="pad narrow"><h1 class="t">Practice first</h1><p class="sub">Finish the practice checks, then you can read any chapter and answer the marked words as you go.</p><a class="btn wide" href="#/check">Go to practice</a></main>`;

const PLACE_KEY = "kjme-read";
function lastPlace(): Place | null {
  try { return placeIn(readHash(JSON.parse(localStorage.getItem(PLACE_KEY) ?? "null") as Place)); } catch { return null; }
}

async function loadRead(): Promise<void> {
  const r = state.read;
  r.books ??= (await api<{ books: Books }>("GET", "/api/read/books")).books;
  const at = placeIn(location.hash);
  if (!at) return location.replace(readHash(startPlace(r.books, lastPlace())));
  r.place = at; r.find = undefined;
  if (!sameChapter(r.chapter, at)) await loadChapter(at);
}

async function loadChapter(at: Place): Promise<void> {
  const r = state.read;
  r.chapter = undefined; r.at = undefined; render(); scrollTo(0, 0);
  const c = await api<{ verses: [number, string][] | null; spots: ReadSpot[] }>("GET", `/api/read?book=${at.book}&ch=${at.ch}`);
  r.chapter = { book: at.book, ch: at.ch, ...c };
  try { localStorage.setItem(PLACE_KEY, JSON.stringify({ book: at.book, ch: at.ch })); } catch { /* storage off */ }
}

/** After a chapter loads: to the verse the address names, lit for a moment. */
function placeRead(): void {
  const v = state.read.place.v, el = v ? document.getElementById(`v${v}`) : null;
  if (!el) return;
  el.scrollIntoView({ block: "center" });
  el.classList.add("lit");
  setTimeout(() => el.classList.remove("lit"), 1600);
}

const motion = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Opens the sheet for a word and scrolls so the word stays in sight above it (or beside it on a wide screen). */
function openSpot(i: number): void {
  if (!openAt(state.read, i)) return;
  render();
  const el = app.querySelector<HTMLElement>(`.rspot[data-read="${i}"]`);
  if (el) keepInSight(el);
}

function keepInSight(el: HTMLElement): void {
  const by = scrollFor(el.getBoundingClientRect().top, innerHeight, innerWidth >= 1000, sheetHeight());
  if (by) scrollBy({ top: by, behavior: motion() });
}
const sheetHeight = () => app.querySelector<HTMLElement>(".sheet")?.offsetHeight;

function closeRead(): void {
  if (closeIn(state.read)) render();
}

function pickRead(d: DOMStringMap): void {
  state.read.pick = parsePick(d.rpick);
  refresh(["sheet"]);
  if (state.read.pick && "own" in state.read.pick) document.getElementById("read-own")?.focus();
}

/** Scrolls the picker so the open book sits near its top; only when it is low down, unless `always`. */
function scrollPicker(always: boolean): void {
  const el = app.querySelector<HTMLElement>(".bk.on"), pane = app.querySelector<HTMLElement>(".pick");
  if (el && pane) pane.scrollTop = pickerScroll(el.offsetTop, pane, always);
}

function toggleBook(d: DOMStringMap): void {
  if (!toggleBookIn(state.read, d.rbook)) return;
  refresh(["pick-list"]);
  scrollPicker(false);
}

/** Opens or closes the book picker; from the search button, with the cursor in the search box. */
function togglePicker(search: boolean): void {
  if (state.read.find && !search) return closeRead();
  openPicker(state.read); render();
  if (search) document.getElementById("read-q")?.focus();
  else scrollPicker(true);
}

function jump(): void {
  const r = state.read, to = r.find ? findRef(r.find.q, r.books) : null;
  if (!to) return;
  const hash = readHash(to);
  r.find = undefined;
  if (location.hash === hash) { render(); placeRead(); } else location.hash = hash;
}

/** Saves the answer to the open word. It stays marked, now green, until the rule settles it. */
async function saveRead(): Promise<void> {
  const x = saveOf(state.read);
  if (!x || state.busy) return;
  state.busy = true; app.querySelector("[data-live=read-save]")?.replaceWith(htmlOf(saveButton(state.read, true)));
  try {
    await api("POST", "/api/answer", answerBody(x));
  } catch (e) {
    state.busy = false;
    return saveFailed(e);
  }
  state.busy = false;
  toast(savedIn(state.read, x));
}

/** A word someone else settled meanwhile reloads the chapter; anything else is told. */
async function saveFailed(e: unknown): Promise<void> {
  if (e instanceof ApiError && e.status === 409) { state.read.chapter = undefined; state.read.at = undefined; await run(loadRead); }
  toast(message(e));
}

const htmlOf = (h: string) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild!; };

// ---- actions ----------------------------------------------------------------------------------------------

function answersFor(c: Check) {
  const answers = answersOf((c.card.view as CardView).spots, c.picks, c.reason);
  if ("missing" in answers) throw new Error(answers.missing);
  return answers;
}

/** A practice answer shows Raymond's ruling straight away; it is sent in the background, only to count progress. */
function sendPractice(c: Check, ruling: PracticeResult): void {
  const answers = answersFor(c);
  dropDraft(c.card.id);
  c.result = ruling;
  if (state.me) state.me.practice.done++;
  scrollTo(0, 0);
  void api("POST", "/api/answer", { card: c.card.id, answers }).catch((e: unknown) => { state.error = message(e); render(); });
}

/** Keeps a sent check ready to share, for people who can; for anyone else, just says it was saved. */
function saved(c: Check, status: string): void {
  state.sent = state.me?.share ? sentCheck(c.card.view as CardView, c.picks, status, bookName(c.card.book)) : undefined;
  if (!state.sent) toast("Saved. Next one.");
}

/** Sends the answers. A check changed while it was open comes back fresh, with the reason the send failed. */
async function send(): Promise<void> {
  const c = state.check;
  if (!c) return;
  if (c.ruling) return sendPractice(c, c.ruling);
  const { status } = await api<{ status: string }>("POST", "/api/answer", { card: c.card.id, answers: answersFor(c) }).catch(async (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) { dropDraft(c.card.id); await loadCheck(); }
    throw e;
  });
  dropDraft(c.card.id);
  await loadMe();
  saved(c, status);
  await loadCheck();
}

async function ruleCard(id: string): Promise<void> {
  const v = state.hard?.find((h) => h.card.id === id)?.card.view as CardView | undefined;
  if (!v) return;
  await api("POST", "/api/rule", { card: id, answers: ruling(v.spots, state.hardPicks) });
  state.hardPicks = {}; state.hardAt = undefined;
  await loadHard();
  toast("Ruled. The Mac saves it on its next sync.");
}

async function removeHelper(email: string): Promise<void> {
  await api("DELETE", `/api/helpers?email=${encodeURIComponent(email)}`);
  await loadTeam();
}

/** Copies a welcome message for a new helper, so Raymond can paste it to them; says so, or what to send if it can't. */
async function invite(name: string): Promise<void> {
  const text = `Hi ${name}, you're on the KJME review team. Go to ${location.origin} and sign in with this email address; you'll be sent a code. You'll start with a few practice checks.`;
  try { await navigator.clipboard.writeText(text); toast(`Added ${name}. A welcome message is copied; paste it to them.`); }
  catch { toast(`Added ${name}. Send them ${location.origin} to sign in.`); }
}

const parsePick = (s: string | undefined): Pick | undefined => { try { return JSON.parse(s ?? "") as Pick; } catch { return undefined; } };

function allUnsure(): void {
  const c = state.check;
  if (!c || state.busy) return;
  c.picks = c.picks.map(() => ({ unsure: true }));
  void run(send);
}

const ACTIONS: Record<string, (d: DOMStringMap) => void> = {
  send: () => void run(send),
  "all-unsure": allUnsure,
  // The last practice card leads home, to pick a book.
  next: () => { if (practiceOver(location.hash, state.me?.practice)) location.hash = "#/home"; else void run(loadCheck); },
  share: () => { if (state.sent) openShare(state.sent.title, state.sent.subjects); },
  sharing: (d) => { if (d.email) void run(async () => { await api("PATCH", "/api/helpers", { email: d.email, share: d.on === "1" }); await loadTeam(); }); },
  remove: (d) => { if (d.email && confirm(`Remove ${d.name}? Their answers stay, but they can no longer sign in.`)) void run(() => removeHelper(d.email!)); },
  accept: (d) => { if (d.email) void run(async () => { const r = await api<{ name: string }>("POST", "/api/applicants/add", { email: d.email }); await loadTeam(); await invite(r.name); }); },
  dismiss: (d) => { if (d.email && confirm(`Dismiss ${d.name}'s request?`)) void run(async () => { await api("DELETE", `/api/applicants?email=${encodeURIComponent(d.email!)}`); await loadTeam(); }); },
  rule: (d) => { if (d.card) void run(() => ruleCard(d.card!)); },
  find: () => togglePicker(false),
  search: () => togglePicker(true),
  close: closeRead,
  "close-find": () => { state.read.find = undefined; setTimeout(render, 0); },
  jump,
  "read-save": () => void saveRead(),
};

function pickSpot(d: DOMStringMap): void {
  if (!state.check) return;
  const i = Number(d.pick), p = parsePick(d.val);
  state.check.picks[i] = keepTyped(p, state.check.picks[i]);
  state.error = undefined; saveDraft(); render();
  if (p && "own" in p) document.getElementById(`own-${i}`)?.focus();
}

function pickHard(d: DOMStringMap): void {
  const p = keepTyped(parsePick(d.val), state.hardPicks[d.key!]);
  if (p) state.hardPicks[d.key!] = p;
  render();
}

function openHard(d: DOMStringMap): void {
  state.hardAt = d.hard; state.hardPicks = {}; render(); scrollTo(0, 0);
}

const CLICKS: [string, (d: DOMStringMap) => void][] = [
  ["pick", pickSpot], ["key", pickHard], ["hard", openHard], ["act", (d) => ACTIONS[d.act!]?.(d)],
  ["read", (d) => openSpot(Number(d.read))], ["rpick", pickRead], ["rbook", toggleBook],
];

app.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-pick],[data-key],[data-act],[data-hard],[data-read],[data-rpick],[data-rbook]");
  if (t) CLICKS.find(([k]) => t.dataset[k] !== undefined)?.[1](t.dataset);
});

const INPUTS: Record<string, (t: HTMLInputElement) => void> = {
  own: (t) => { if (state.check) { state.check.picks[Number(t.dataset.own)] = { own: t.value }; saveDraft(); refresh(); } },
  hown: (t) => { state.hardPicks[t.dataset.hown!] = { own: t.value }; refresh(); },
  reason: (t) => { if (state.check) { state.check.reason = t.value; saveDraft(); } },
  rown: (t) => { state.read.pick = { own: t.value }; refresh(["read-save"]); },
  rreason: (t) => { state.read.reason = t.value; },
  rfind: (t) => { const f = state.read.find; if (f) { f.q = t.value; f.book = findRef(t.value, state.read.books)?.book ?? f.book; refresh(["pick-list"]); } },
};

app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  const k = Object.keys(INPUTS).find((x) => t.dataset[x] !== undefined);
  if (k) INPUTS[k]!(t);
});

app.addEventListener("submit", (e) => {
  const f = e.target as HTMLFormElement;
  if (f.dataset.form !== "add") return;
  e.preventDefault();
  const data = new FormData(f), name = String(data.get("name") ?? ""), email = String(data.get("email") ?? "");
  void run(async () => { const h = await api<{ name: string }>("POST", "/api/helpers", { name, email }); await loadTeam(); await invite(h.name); });
});

const READ_KEYS = { close: closeRead, jump };
document.addEventListener("keydown", (e) => {
  const a = page() === "read" ? keyAction(e.key, (e.target as HTMLElement).id) : null;
  if (a) READ_KEYS[a]();
});

const show = async () => { await run(LOADS[page()]); if (page() === "read") placeRead(); };
addEventListener("hashchange", () => { state.error = undefined; state.sent = undefined; void show(); });

async function start(): Promise<void> {
  try { await loadMe(); } catch (e) { state.error = message(e); return render(); }
  if (state.me?.owner) void loadHard().then(render, () => undefined);
  await show();
}
void start();
