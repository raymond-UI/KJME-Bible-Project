// Where the data comes from: a standalone build inlines it; the web app fetches data/index.json and one file per book.
import type { DriftAnswer, GlossaryRuling, Manifest, ViewerData } from "./types";
import type { Answer } from "./answers";
import { readReply, type SaveResult } from "./save";

interface Inline { manifest: Manifest; books: Record<string, ViewerData> }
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

export function loadBook(manifest: Manifest, code: string): Promise<ViewerData> {
  const i = inline();
  if (i?.books[code]) return Promise.resolve(i.books[code]);
  const entry = manifest.books.find((b) => b.code === code);
  if (!entry) return Promise.reject(new Error(`no data for ${code}`));
  let p = cache.get(code);
  if (!p) {
    p = fetch(`data/${entry.file}`, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`data/${entry.file}: ${r.status}`);
      return r.json() as Promise<ViewerData>;
    });
    p.catch(() => cache.delete(code));
    cache.set(code, p);
  }
  return p;
}

/** Drop a book from the cache, so the next load fetches it again. */
export const forget = (code: string) => { cache.delete(code); };

/** Whether this server can save decisions: only the dev server, and only for this machine. A standalone file cannot. */
export async function canSave(): Promise<boolean> {
  if (inline()) return false;
  try {
    const r = await fetch("api/live", { cache: "no-store" });
    return r.ok && (await r.json()).send === true;
  } catch { return false; }
}

/** Resolve an escalated passage with these answers, then re-export the book: whether the run took it, and what to say. */
export async function saveDecision(run: string, batch: string, answers: Answer[], question?: string): Promise<SaveResult> {
  try {
    const r = await fetch("api/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run, batch, answers, question }) });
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

/** localStorage under the "kjme:" prefix, the same keys the single-file viewer used. */
export const store = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem("kjme:" + k); return v == null ? d : (JSON.parse(v) as T); } catch { return d; }
  },
  set(k: string, v: unknown): void {
    try { localStorage.setItem("kjme:" + k, JSON.stringify(v)); } catch { /* storage full or blocked */ }
  },
};
