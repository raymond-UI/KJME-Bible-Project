// Loads the list of exported books, picks one (from the address, then the last one opened) and loads its data.
import { useEffect, useState } from "react";
import type { Manifest, ViewerData } from "./types";
import { canSave, forget, loadBook, loadManifest, store } from "./data";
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

type Failure = { code: string | null; msg: string };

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
  const [live, setLive] = useState(false);
  const { data, reload } = useBook(manifest, code, setManifest, setError);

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

  if (error && (error.code === null || error.code === code)) return <div className="boot">Could not load the review data. {error.msg}</div>;
  if (manifest && !manifest.books.length) return <div className="boot">No books have been exported yet. Run <code>bun src/cli.ts export-viewer</code> in harness/.</div>;
  if (!manifest || !data || data.code !== code) return <div className="boot">Loading…</div>;
  return <Viewer key={code} data={data.d} manifest={manifest} code={code} switchBook={switchBook} live={live} reload={reload} />;
}
