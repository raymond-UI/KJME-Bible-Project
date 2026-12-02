// The review team's screen: helpers answer one check at a time; Raymond also gets Team, Progress and Hard cards.
// Plain DOM: each page is an HTML string from views.ts, rendered into #app from `state`; clicks are routed by their
// data attributes to small handlers. Anything with a decision in it lives in logic.ts or views.ts, where it is tested.
import "./app.css";
import type { Card } from "../src/types";
import { answersOf, keepTyped, ruling, type CardView, type Pick } from "./logic";
import { bookIn, check, practiceOver, staleCheck, hardPage, home, pageFor, progressPage, shell, signedOut, teamPage, type Applicant, type Check, type Hard, type Helper, type Me, type Page, type PracticeResult, type Progress } from "./views";

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, { ...init, credentials: "same-origin" });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(data.error ?? `Something went wrong (${r.status}).`);
  return data;
}

const state: {
  me?: Me; error?: string; toast?: string; busy: boolean;
  check?: Check | null; team?: Helper[]; applicants?: Applicant[]; progress?: Progress; hard?: Hard[]; hardAt?: string; hardPicks: Record<string, Pick>;
} = { busy: false, hardPicks: {} };

const page = (): Page => pageFor(location.hash, state.me?.owner === true);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const app = document.getElementById("app")!;

const BODIES: Record<Page, () => string> = {
  home: () => home(state.me!, state.progress),
  check: () => check(state.check, state.me?.today ?? 0, state.busy, bookIn(location.hash)),
  team: () => teamPage(state.team, state.busy, state.applicants),
  progress: () => progressPage(state.progress),
  hard: () => hardPage(state.hard, state.hardAt, state.hardPicks, state.busy),
};

const html = () => (state.me ? signedIn(state.me) : signedOut(state.error));
function signedIn(me: Me): string {
  const p = page();
  return shell(me, p, { hardCount: state.hard?.length ?? 0, error: state.error, toast: state.toast }, BODIES[p]());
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

/** Updates only the parts marked data-live (the verse preview, Send and Rule), so a field being typed in is left alone. */
function refresh(): void {
  const fresh = document.createElement("div");
  fresh.innerHTML = html();
  for (const el of fresh.querySelectorAll<HTMLElement>("[data-live]")) app.querySelector(`[data-live="${el.dataset.live}"]`)?.replaceWith(el);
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

const loadMe = async () => { state.me = await api<Me>("GET", "/api/me"); };
const loadProgress = async () => { state.progress = await api<Progress>("GET", "/api/progress"); };
const loadHard = async () => { state.hard = (await api<{ cards: Hard[] }>("GET", "/api/hard")).cards; };
const loadTeam = async () => {
  const [t, a] = await Promise.all([api<{ helpers: Helper[] }>("GET", "/api/team"), api<{ applicants: Applicant[] }>("GET", "/api/applicants")]);
  state.team = t.helpers; state.applicants = a.applicants;
};

type Next = { card: Card | null; practice?: { done: number; total: number } };
const checkOf = (r: Next): Check | null =>
  r.card ? { card: r.card, practice: r.practice ?? { done: 0, total: 0 }, picks: (r.card.view as CardView).spots.map(() => undefined), reason: "" } : null;

async function loadCheck(): Promise<void> {
  state.check = undefined; render();
  const book = bookIn(location.hash);
  state.check = checkOf(await api<Next>("GET", `/api/next${book ? `?book=${book}` : ""}`));
  scrollTo(0, 0);
}

const LOADS: Record<Page, () => Promise<void>> = {
  home: async () => { await Promise.all([loadMe(), loadProgress()]); },
  // After "All done" too, so cards uploaded since then show up.
  check: async () => { if (staleCheck(state.check, bookIn(location.hash))) await loadCheck(); },
  team: loadTeam,
  progress: loadProgress,
  hard: loadHard,
};

// ---- actions ----------------------------------------------------------------------------------------------

function answersFor(c: Check) {
  const answers = answersOf((c.card.view as CardView).spots, c.picks, c.reason);
  if ("missing" in answers) throw new Error(answers.missing);
  return answers;
}

async function afterSend(c: Check, r: { status: string } & Partial<PracticeResult>): Promise<void> {
  if (r.status !== "practice") { toast("Saved. Next one."); return loadCheck(); }
  c.result = { ruled: r.ruled ?? [], note: r.note };
  scrollTo(0, 0);
}

async function send(): Promise<void> {
  const c = state.check;
  if (!c) return;
  const r = await api<{ status: string } & Partial<PracticeResult>>("POST", "/api/answer", { card: c.card.id, answers: answersFor(c) });
  await loadMe();
  await afterSend(c, r);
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
  remove: (d) => { if (d.email && confirm(`Remove ${d.name}? Their answers stay, but they can no longer sign in.`)) void run(() => removeHelper(d.email!)); },
  accept: (d) => { if (d.email) void run(async () => { const r = await api<{ name: string }>("POST", "/api/applicants/add", { email: d.email }); await loadTeam(); toast(`Added ${r.name}. Send them the link yourself.`); }); },
  dismiss: (d) => { if (d.email && confirm(`Dismiss ${d.name}'s request?`)) void run(async () => { await api("DELETE", `/api/applicants?email=${encodeURIComponent(d.email!)}`); await loadTeam(); }); },
  rule: (d) => { if (d.card) void run(() => ruleCard(d.card!)); },
};

function pickSpot(d: DOMStringMap): void {
  if (!state.check) return;
  const i = Number(d.pick), p = parsePick(d.val);
  state.check.picks[i] = keepTyped(p, state.check.picks[i]);
  state.error = undefined; render();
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
];

app.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-pick],[data-key],[data-act],[data-hard]");
  if (t) CLICKS.find(([k]) => t.dataset[k] !== undefined)?.[1](t.dataset);
});

const INPUTS: Record<string, (t: HTMLInputElement) => void> = {
  own: (t) => { if (state.check) { state.check.picks[Number(t.dataset.own)] = { own: t.value }; refresh(); } },
  hown: (t) => { state.hardPicks[t.dataset.hown!] = { own: t.value }; refresh(); },
  reason: (t) => { if (state.check) state.check.reason = t.value; },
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
  void run(async () => { await api("POST", "/api/helpers", { name, email }); await loadTeam(); toast(`Added ${name.trim().split(/\s+/)[0]}.`); });
});

const show = () => run(LOADS[page()]);
addEventListener("hashchange", () => { state.error = undefined; void show(); });

async function start(): Promise<void> {
  try { await loadMe(); } catch (e) { state.error = message(e); return render(); }
  if (state.me?.owner) void loadHard().then(render, () => undefined);
  await show();
}
void start();
