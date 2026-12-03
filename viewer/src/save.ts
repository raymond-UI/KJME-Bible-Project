// Server-side checks on a save request, kept apart from serve.ts so they can be tested.

/** A run or batch id: letters, digits, "_", "." and "-", starting with a letter or digit and never "..", so it can't be a path or a flag. */
const ID = /^(?!.*\.\.)[A-Za-z0-9][\w.-]*$/;

/**
 * One passage's answers, or with `question` one doubted word's answers for every verse it is in (`batch` is one of them).
 * `bulk` marks a save made by confirming many judged answers at once, not one by one.
 */
export interface ResolveBody { run: string; batch: string; answers: unknown[]; question?: string; bulk?: boolean }
export const validSave = (b: any): b is ResolveBody =>
  !!b && ID.test(String(b.run)) && ID.test(String(b.batch)) && Array.isArray(b.answers) && (b.question === undefined || ID.test(String(b.question))) &&
  (b.bulk === undefined || typeof b.bulk === "boolean");

/** The harness command that writes a save into the run. */
export const resolveArgs = ({ run, batch, answers, question, bulk }: ResolveBody): string[] => [
  ...(question
    ? ["answer-question", "--run", run, "--question", question, "--answers", JSON.stringify(answers)]
    : ["resolve", "--run", run, "--batch", batch, "--answers", JSON.stringify(answers)]),
  ...(bulk ? ["--bulk"] : []),
];

/** A person's rulings on proposed glossary entries, for the run the page shows. */
export interface RuleBody { run: string; rulings: { id: string; verdict: string; applies_when?: string }[] }
export const validRule = (b: any): b is RuleBody =>
  !!b && ID.test(String(b.run)) && Array.isArray(b.rulings) && b.rulings.length > 0 &&
  b.rulings.every((r: any) => r && ID.test(String(r.id)) && ["approve", "reject", "narrow"].includes(r.verdict) && (r.applies_when === undefined || typeof r.applies_when === "string"));

/** The harness command that writes the rulings into the shared glossary. */
export const ruleArgs = ({ run, rulings }: RuleBody): string[] => ["glossary-rule", "--run", run, "--rulings", JSON.stringify(rulings)];

/** A person's ruling on a drift group: how its form reads in each verse it shows. */
export interface DriftBody { run: string; group: string; answers: { verse_id: string; wording: string | null }[] }
// Group ids carry the form's words and punctuation ("G-GEN-said-unto-him-,-behold"); they go to the harness as one argument, never through a shell.
const GROUP = /^G-\S{1,160}$/;
export const validDrift = (b: any): b is DriftBody =>
  !!b && ID.test(String(b.run)) && GROUP.test(String(b.group)) && Array.isArray(b.answers) && b.answers.length > 0 &&
  b.answers.every((a: any) => a && ID.test(String(a.verse_id)) && (a.wording === null || (typeof a.wording === "string" && a.wording.trim() !== "")));

/** The harness command that rewrites the group's verses as the person ruled. */
export const driftArgs = ({ run, group, answers }: DriftBody): string[] => ["drift-rule", "--run", run, "--group", group, "--answers", JSON.stringify(answers)];

/** Why a save from a page built on another run must be refused, or null (A1-8): the viewer holds one run per book. */
export function staleRun(books: { code: string; run: string }[], { run, batch }: ResolveBody): string | null {
  const have = books.find((b) => b.code === batch.split(".")[0]);
  if (!have || have.run === run) return null;
  return `This page shows run ${run}, but the viewer now holds ${have.run}. Reload the page and answer again.`;
}

/**
 * Whether a request came from a page served here. A browser sends Origin on a cross-site POST, so a page on another
 * site cannot save through this server; a request with no Origin (curl on this machine) is let through.
 */
export function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}

/** The address to listen on: this machine only, unless KJME_ALLOW_LAN=1 opens the viewer to the LAN. */
export const listenHost = (env: Record<string, string | undefined>) => (env.KJME_ALLOW_LAN === "1" ? "0.0.0.0" : "127.0.0.1");

/**
 * The reply to a save: a failed resolve is an error, but a resolve that worked and an export that failed is a save,
 * so the page can say so instead of offering Save again on a decision the run already holds (A1-16c).
 */
export function saveReply(resolveErr: string | null, exportErr: string | null): { status: number; body: string } {
  if (resolveErr) return { status: 500, body: resolveErr };
  return { status: 200, body: JSON.stringify(exportErr ? { ok: true, exported: false, error: exportErr } : { ok: true, exported: true }) };
}

/** What the page makes of the reply: whether the run holds the decision, and what to tell the reader. */
export interface SaveResult { saved: boolean; note: string | null }
export function readReply(run: string, status: number, text: string): SaveResult {
  if (status < 200 || status >= 300) return { saved: false, note: text || `The server said ${status}.` };
  let r: { exported?: boolean; error?: string } = {};
  try { r = JSON.parse(text); } catch { /* an old server: a plain OK */ }
  if (r.exported !== false) return { saved: true, note: null };
  return { saved: true, note: `Saved to the run, but the viewer file did not update (${r.error ?? "export failed"}). In harness/, run bun src/cli.ts export-viewer --run ${run}, then reload.` };
}

/** Runs `work` at once with its argument; a call that lands while it runs folds into one more run, with null, after it. */
export function coalesced<T>(work: (arg: T | null) => Promise<void>): (arg: T) => Promise<void> {
  let running = false, again = false;
  return async (arg) => {
    if (running) { again = true; return; }
    running = true;
    try {
      let a: T | null = arg;
      do { again = false; await work(a); a = null; } while (again);
    } finally { running = false; }
  };
}

/** Whether a browser's Accept-Encoding takes gzip (and doesn't refuse it with q=0). */
export const acceptsGzip = (h: string | null) => !!h && /(^|,)\s*gzip\s*(;\s*q=(?!0(\.0*)?\s*(,|$))[\d.]+)?\s*(,|$)/i.test(h);

/** How to answer for a book file: missing (404), unchanged since the browser's copy (304), or sent, gzipped if it takes that. */
export function dataPlan(name: string, exists: boolean, tag: string, h: Headers): { status: number; body: string | null; gzip: boolean; extra: Record<string, string> } {
  if (!/^[\w.-]+\.json$/.test(name) || !exists) return { status: 404, body: "Not found", gzip: false, extra: {} };
  if (h.get("if-none-match") === tag) return { status: 304, body: null, gzip: false, extra: {} };
  const gzip = acceptsGzip(h.get("accept-encoding"));
  return { status: 200, body: null, gzip, extra: gzip ? { "Content-Encoding": "gzip" } : {} };
}
