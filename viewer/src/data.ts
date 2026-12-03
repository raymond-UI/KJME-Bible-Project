// Where the data comes from: a standalone build inlines it; the web app fetches data/index.json and one file per book.
import type { DriftAnswer, GlossaryProposal, GlossaryRuling, Manifest, ViewerData } from "./types";
import type { Answer } from "./answers";
import { readReply, type SaveResult } from "./save";
import { applyOps, diffOps, synced, type Op, type State } from "./sync";

interface Inline { manifest: Manifest; books: Record<string, ViewerData>; proposals?: GlossaryProposal[] }
declare global { interface Window { __KJME_INLINE__?: Inline } }

const inline = () => window.__KJME_INLINE__;

export async function loadManifest(): Promise<Manifest> {
  const i = inline();
  if (i) return i.manifest;
  const r = await fetch("data/index.json", { cache: "no-cache" });
  if (!r.ok) throw new Error(`data/index.json: ${r.status}`);
  return r.json();
}

const cache = new Map<string, Promise<ViewerData>>();

let shared: Promise<GlossaryProposal[]> | null = null;

/** The glossary proposals every book shares, kept in one file beside the books. None if it isn't there. */
function loadProposals(): Promise<GlossaryProposal[]> {
  shared ??= fetch("data/glossary.json", { cache: "no-cache" })
    .then((r) => (r.ok ? (r.json() as Promise<{ proposals?: GlossaryProposal[] }>) : { proposals: [] }))
    .then((j) => j.proposals ?? [], () => []);
  return shared;
}

/** A book with the shared proposals put back in, unless the book still carries its own. */
export const withProposals = (d: ViewerData, proposals: GlossaryProposal[]): ViewerData => (d.proposals ? d : { ...d, proposals });

export function loadBook(manifest: Manifest, code: string): Promise<ViewerData> {
  const i = inline();
  if (i?.books[code]) return Promise.resolve(withProposals(i.books[code], i.proposals ?? []));
  const entry = manifest.books.find((b) => b.code === code);
  if (!entry) return Promise.reject(new Error(`no data for ${code}`));
  let p = cache.get(code);
  if (!p) {
    p = fetch(`data/${entry.file}`, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`data/${entry.file}: ${r.status}`);
      return r.json() as Promise<ViewerData>;
    }).then(async (d) => withProposals(d, d.proposals ? [] : await loadProposals()));
    p.catch(() => cache.delete(code));
    cache.set(code, p);
  }
  return p;
}

/** Drop a book and the shared proposals from the cache, so the next load fetches them again. */
export const forget = (code: string) => { cache.delete(code); shared = null; };

/** Whether this server can save decisions: only the dev server, and only for this machine. A standalone file cannot. */
export async function canSave(): Promise<boolean> {
  if (inline()) return false;
  try {
    const r = await fetch("api/live", { cache: "no-store" });
    return r.ok && (await r.json()).send === true;
  } catch { return false; }
}

/** Resolve an escalated passage with these answers, then re-export the book: whether the run took it, and what to say. */
export async function saveDecision(run: string, batch: string, answers: Answer[], question?: string, bulk?: boolean): Promise<SaveResult> {
  try {
    const r = await fetch("api/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run, batch, answers, question, bulk }) });
    return readReply(run, r.status, await r.text());
  } catch (e) { return { saved: false, note: `Could not reach the server: ${(e as Error).message}` }; }
}

/** Rule on a form's proposed glossary entries through the dev server. */
async function post(path: string, run: string, body: object): Promise<SaveResult> {
  try {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run, ...body }) });
    return readReply(run, r.status, await r.text());
  } catch (e) { return { saved: false, note: `Could not reach the server: ${(e as Error).message}` }; }
}

export const saveRulings = (run: string, rulings: GlossaryRuling[]) => post("api/glossary", run, { rulings });

/** Rule on a drift group: how its form reads in each verse the card shows. */
export const saveDrift = (run: string, group: string, answers: DriftAnswer[]) => post("api/drift", run, { group, answers });

const raw = (k: string): unknown => {
  try { const v = localStorage.getItem("kjme:" + k); return v == null ? undefined : JSON.parse(v); } catch { return undefined; }
};
const put = (k: string, v: unknown) => {
  try { localStorage.setItem("kjme:" + k, JSON.stringify(v)); } catch { /* storage full or blocked */ }
};

/** localStorage under the "kjme:" prefix, the same keys the single-file viewer used. Work on a run is also sent to the server once sync starts. */
export const store = {
  get<T>(k: string, d: T): T {
    const v = raw(k);
    return v === undefined ? d : (v as T);
  },
  set(k: string, v: unknown): void {
    if (syncing && synced(k)) queue(diffOps(k, raw(k), v));
    put(k, v);
  },
};

let syncing = false, failing = false, timer: ReturnType<typeof setTimeout> | undefined;
const pending = () => (raw("syncq") as Op[] | undefined) ?? [];

/** Changes not yet on the server, and whether the last try to send them failed. */
export interface SyncStatus { waiting: number; failing: boolean }
const watchers = new Set<(s: SyncStatus) => void>();
const tell = () => { const s = { waiting: pending().length, failing }; for (const w of watchers) w(s); };
export function watchSync(w: (s: SyncStatus) => void): () => void {
  watchers.add(w); w({ waiting: pending().length, failing });
  return () => { watchers.delete(w); };
}

const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void pushState(), ms); };

/** Changes wait in the browser until the server has them, so none is lost to a dropped connection. */
function queue(ops: Op[]): void {
  if (!ops.length) return;
  put("syncq", [...pending(), ...ops]);
  tell();
  later(400);
}

/** Send the changes waiting here: whether the server has them all. A failed send is tried again every few seconds. */
export async function pushState(keepalive = false): Promise<boolean> {
  clearTimeout(timer);
  const q = pending();
  if (!q.length) return true;
  let ok = false;
  try {
    const r = await fetch("api/state", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops: q }), keepalive });
    ok = r.ok;
    if (ok) put("syncq", pending().slice(q.length));
  } catch { /* offline: tried again below */ }
  failing = !ok;
  if (!ok || pending().length) later(ok ? 400 : 5000);
  tell();
  return ok;
}

/** Send what is waiting, then take the server's copy of the work: whether anything here changed. A browser's first sync
 * adds its own work to the server's rather than giving it up: marks made before sync existed are kept. */
export async function pullState(): Promise<boolean> {
  syncing = true;
  if (!(await pushState())) return false;
  try {
    const r = await fetch("api/state", { cache: "no-store" });
    if (!r.ok) return false;
    const got = (await r.json()) as State;
    const mine = Object.keys(localStorage).filter((k) => k.startsWith("kjme:")).map((k) => k.slice(5)).filter(synced);
    const up = raw("synced") ? mine.filter((k) => !(k in got)).map((k) => ({ key: k, value: raw(k) })) : mine.flatMap((k) => diffOps(k, got[k], raw(k)).filter((o) => !o.del));
    const state = applyOps(got, up);
    let changed = false;
    for (const [k, v] of Object.entries(state)) if (synced(k) && JSON.stringify(raw(k)) !== JSON.stringify(v)) { put(k, v); changed = true; }
    queue(up);
    put("synced", true);
    return changed;
  } catch { return false; }
}
