// Loads the list of exported books, picks one (from the address, then the last one opened) and loads its data.
import { useEffect, useState, type ReactNode } from "react";
import type { Manifest, ViewerData } from "./types";
import { canSave, forget, loadBook, loadManifest, pullState, pushState, store, watchSync, type SyncStatus } from "./data";
import { Viewer } from "./Viewer";

/** #php opens Philippians; #v-PHP-1-1 opens it at that verse. */
function bookFromHash(m: Manifest): string | null {
  const h = location.hash.slice(1);
  const code = (h.startsWith("v-") ? h.slice(2).split("-")[0] : h).toUpperCase();
  return m.books.some((b) => b.code === code) ? code : null;
}

function pickBook(m: Manifest): string | null {
  const saved = store.get<string | null>("book", null);
  return bookFromHash(m) ?? (m.books.some((b) => b.code === saved) ? saved : null) ?? m.books[0]?.code ?? null;
}

/** Where the server saves, your work is shared with it: taken when the page opens and whenever you come back to it,
 * sent when you leave. Counts the times it brought changes, so the review reopens on them; -1 until the first is in. */
function useSync(live: boolean | null): number {
  const [rev, setRev] = useState(-1);
  useEffect(() => {
    if (!live) return;
    let busy = false;
    const pull = async () => {
      if (busy) return;
      busy = true;
      const changed = await pullState();
      busy = false;
      setRev((r) => (r < 0 ? 0 : changed ? r + 1 : r));
    };
    const seen = () => (document.visibilityState === "visible" ? void pull() : void pushState(true));
    void pull();
    document.addEventListener("visibilitychange", seen);
    const back = () => void pushState();
    window.addEventListener("focus", pull);
    window.addEventListener("online", back);
    return () => { document.removeEventListener("visibilitychange", seen); window.removeEventListener("focus", pull); window.removeEventListener("online", back); };
  }, [live]);
  // Where nothing is shared there is nothing to wait for.
  return live === false ? Math.max(rev, 0) : rev;
}

/** Says so while changes have not reached the Mac; nothing once they have. */
function SyncNote() {
  const [s, setS] = useState<SyncStatus>({ waiting: 0, failing: false });
  useEffect(() => watchSync(setS), []);
  if (!s.waiting) return null;
  const n = `${s.waiting} change${s.waiting === 1 ? "" : "s"}`;
  return <div className={`syncnote${s.failing ? " bad" : ""}`} role="status">{s.failing ? `Can't reach the Mac. ${n} kept here, trying again.` : `Sending ${n}…`}</div>;
}

type Failure = { code: string | null; msg: string };

/** What to show instead of the review while it can't open yet, or null once it can. */
function bootNote(error: Failure | null, code: string | null, manifest: Manifest | null, ready: boolean): ReactNode {
  if (error && (error.code === null || error.code === code)) return <>Could not load the review data. {error.msg}</>;
  if (manifest && !manifest.books.length) return <>No books have been exported yet. Run <code>bun src/cli.ts export-viewer</code> in harness/.</>;
  return manifest && ready ? null : "Loading…";
}

/** The book's data, fetched again after `reload`. The old text stays on screen until the new one arrives. */
function useBook(manifest: Manifest | null, code: string | null, setManifest: (m: Manifest) => void, setError: (e: Failure) => void) {
  const [data, setData] = useState<{ code: string; d: ViewerData } | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!manifest || !code) return;
    let current = true;
    loadBook(manifest, code).then((d) => { if (current) setData({ code, d }); }, (e: Error) => { if (current) setError({ code, msg: e.message }); });
    return () => { current = false; };
  }, [manifest, code, rev, setError]);
  const reload = async () => {
    if (code) forget(code);
    setManifest(await loadManifest());
    setRev((r) => r + 1);
  };
  return { data, reload };
}

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [live, setLive] = useState<boolean | null>(null);
  const { data, reload } = useBook(manifest, code, setManifest, setError);

  const synced = useSync(live);

  useEffect(() => {
    document.title = "KJME Review";
    loadManifest().then((m) => { setManifest(m); setCode(pickBook(m)); }, (e: Error) => setError({ code: null, msg: e.message }));
    canSave().then(setLive);
  }, []);

  useEffect(() => {
    if (!manifest) return;
    const on = () => { const c = bookFromHash(manifest); if (c) setCode(c); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, [manifest]);


  const switchBook = (c: string) => {
    store.set("book", c);
    if (c === code) return;
    history.replaceState(null, "", "#" + c.toLowerCase());
    setCode(c);
  };

  const wait = bootNote(error, code, manifest, !!data && data.code === code && synced >= 0);
  if (wait || !manifest || !data || !code) return <div className="boot">{wait}</div>;
  return (
    <>
      <Viewer key={`${code}:${synced}`} data={data.d} manifest={manifest} code={code} switchBook={switchBook} live={!!live} reload={reload} />
      {live && <SyncNote />}
    </>
  );
}
