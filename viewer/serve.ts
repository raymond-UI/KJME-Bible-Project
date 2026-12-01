// Dev server: the app with hot reload, the exported book data from public/, and saving decisions through the harness.
// Saving runs the harness on this machine, so it is only offered to this machine (KJME_ALLOW_LAN=1 opens it to the LAN).
import index from "./index.html";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { applyOps, validOps, type State } from "./src/sync";
import { coalesced, dataPlan, driftArgs, listenHost, resolveArgs, ruleArgs, sameOrigin, saveReply, staleRun, validDrift, validRule, validSave, type DriftBody, type ResolveBody, type RuleBody } from "./src/save";

const port = Number(process.env.PORT ?? 3000);
const HARNESS = `${import.meta.dir}/../harness`;

const loopback = (ip: string | undefined) => !!ip && (ip === "::1" || ip.startsWith("127.") || ip === "::ffff:127.0.0.1");
const allowed = (req: Request): boolean => process.env.KJME_ALLOW_LAN === "1" || loopback(server.requestIP(req)?.address);

/** Run a harness command; the error text if it fails. */
async function harness(args: string[]): Promise<string | null> {
  const p = Bun.spawn(["bun", "src/cli.ts", ...args], { cwd: HARNESS, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code === 0) return null;
  const lines = `${err}\n${out}`.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("at "));
  const msg = lines.find((l) => /^error: /i.test(l))?.slice(7);
  return msg ?? (lines.slice(-3).join("\n") || `bun src/cli.ts ${args[0]} exited with ${code}`);
}

/** The books the viewer holds, and the run each came from. */
async function manifestBooks(): Promise<{ code: string; run: string }[]> {
  const f = Bun.file(`${import.meta.dir}/public/data/index.json`);
  return (await f.exists()) ? (await f.json()).books ?? [] : [];
}

/** A bad request, or one from a page on a run the viewer no longer holds: the response that refuses it. */
async function refusal(body: unknown): Promise<Response | null> {
  if (!validSave(body)) return new Response("Send {run, batch, answers} and, for a doubted word, question.", { status: 400 });
  const stale = staleRun(await manifestBooks(), body);
  return stale ? new Response(stale, { status: 409 }) : null;
}

/** Write the answers into the run, then re-export its book for the viewer; the export is skipped if the resolve failed. */
async function resolveAndExport(body: ResolveBody): Promise<{ status: number; body: string }> {
  const resolveErr = await harness(resolveArgs(body));
  return saveReply(resolveErr, resolveErr ? null : await harness(["export-viewer", "--run", body.run]));
}

/** Why a save from another machine or another site's page is refused, or null. */
function foreign(req: Request): Response | null {
  if (!allowed(req)) return new Response("Saving is only open to this machine.", { status: 403 });
  if (!sameOrigin(req.headers.get("origin"), req.headers.get("host"))) return new Response("Saving is only open to pages served here.", { status: 403 });
  return null;
}

/** One save at a time: two harness processes on one run would overwrite each other's record. */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f, f); queue = p.catch(() => {}); return p; };

/** Resolve one escalated passage with the reader's answers, then re-export its book. */
async function resolveDecision(req: Request): Promise<Response> {
  const away = foreign(req);
  if (away) return away;
  const body = await req.json().catch(() => null);
  const refused = await refusal(body);
  if (refused) return refused;
  const r = await serial(() => resolveAndExport(body as ResolveBody));
  // An answer can rule on glossary entries too, which every other book shows.
  if (r.status < 300) void refreshOthers((body as ResolveBody).run);
  return new Response(r.body, { status: r.status });
}

/** A ruling the harness runs as one command: how to check its body, and the command it becomes. */
interface Ruling<B extends { run: string }> { valid: (b: unknown) => b is B; args: (b: B) => string[]; shape: string }

/** A bad ruling request, or one for a run the viewer no longer holds. */
async function rulingRefusal<B extends { run: string }>(r: Ruling<B>, body: unknown): Promise<Response | null> {
  if (!r.valid(body)) return new Response(`Send ${r.shape}.`, { status: 400 });
  const held = (await manifestBooks()).some((b) => b.run === body.run);
  return held ? null : new Response(`The viewer no longer holds run ${body.run}. Reload the page and answer again.`, { status: 409 });
}

async function runAndExport(args: string[], run: string): Promise<{ status: number; body: string }> {
  const err = await harness(args);
  return saveReply(err, err ? null : await harness(["export-viewer", "--run", run]));
}

/** A route that runs one ruling through the harness, then re-exports the book of the run the page shows. */
const rulingRoute = <B extends { run: string }>(r: Ruling<B>, after: (run: string) => void) => async (req: Request): Promise<Response> => {
  const body = await req.json().catch(() => null);
  const refused = foreign(req) ?? (await rulingRefusal(r, body));
  if (refused) return refused;
  const out = await serial(() => runAndExport(r.args(body as B), (body as B).run));
  if (out.status < 300) after((body as B).run);
  return new Response(out.body, { status: out.status });
};

/** The glossary is shared, so every other book still lists a ruled proposal: re-export them, one at a time behind
 * any save, and all of them once more if another ruling lands meanwhile. */
const refreshOthers = coalesced<string>(async (skip) => {
  for (const b of await manifestBooks()) if (b.run !== skip) await serial(() => harness(["export-viewer", "--run", b.run]));
});

/** Your work on each run, shared between the devices you review on. Kept with the runs, out of git. */
const STATE = process.env.KJME_STATE ?? `${HARNESS}/runs/viewer-state.json`;
let state: State = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};

async function putState(req: Request): Promise<Response> {
  const away = foreign(req);
  if (away) return away;
  const body = await req.json().catch(() => null);
  if (!validOps(body)) return new Response("Send {ops: [{key, field, value | del}]}.", { status: 400 });
  state = applyOps(state, body.ops);
  console.log(`${new Date().toISOString()} sync ${body.ops.length} change(s): ${[...new Set(body.ops.map((o) => o.key))].join(", ")}`);
  writeFileSync(STATE + ".tmp", JSON.stringify(state));
  renameSync(STATE + ".tmp", STATE);
  return Response.json({ ok: true });
}

/** Book files gzipped once per version, the last few kept: a phone on mobile data fetches a quarter of the bytes. */
const packed = new Map<string, { tag: string; gz: Uint8Array<ArrayBuffer> }>();
async function gzipped(name: string, tag: string, f: Bun.BunFile): Promise<Uint8Array<ArrayBuffer>> {
  const hit = packed.get(name);
  if (hit?.tag === tag) return hit.gz;
  const gz = Bun.gzipSync(await f.bytes(), { level: 6 }) as Uint8Array<ArrayBuffer>;
  packed.delete(name); packed.set(name, { tag, gz });
  if (packed.size > 8) packed.delete(packed.keys().next().value!);
  return gz;
}

/** An exported book: unchanged since the browser's copy, a 304 with no body; else gzipped when the browser takes it. */
async function dataFile(req: Request): Promise<Response> {
  const name = decodeURIComponent(new URL(req.url).pathname.slice("/data/".length));
  const f = Bun.file(`${import.meta.dir}/public/data/${name}`);
  const tag = `"${f.lastModified}-${f.size}"`;
  const plan = dataPlan(name, await f.exists(), tag, req.headers);
  const headers = { "Cache-Control": "no-cache", ETag: tag, Vary: "Accept-Encoding", "Content-Type": "application/json;charset=utf-8", ...plan.extra };
  if (plan.status !== 200) return new Response(plan.body, { status: plan.status, headers });
  return new Response(plan.gzip ? await gzipped(name, tag, f) : f, { headers });
}

/** Rule on proposed glossary entries. */
const ruleGlossary = rulingRoute<RuleBody>({ valid: validRule, args: ruleArgs, shape: "{run, rulings: [{id, verdict, applies_when}]}" }, (run) => void refreshOthers(run));
/** Rule on a drift group: how its form reads in each verse. */
const ruleDrift = rulingRoute<DriftBody>({ valid: validDrift, args: driftArgs, shape: "{run, group, answers: [{verse_id, wording}]}" }, () => {});

const server: Bun.Server<undefined> = Bun.serve({
  port,
  hostname: listenHost(process.env),
  routes: {
    "/": index,
    "/api/live": (req): Response => Response.json({ send: allowed(req) }),
    "/api/resolve": { POST: resolveDecision },
    "/api/glossary": { POST: ruleGlossary },
    "/api/drift": { POST: ruleDrift },
    "/api/state": { GET: (req) => (allowed(req) ? Response.json(state) : new Response("Only this machine.", { status: 403 })), POST: putState },
    "/data/*": dataFile,
  },
  // KJME_PROD=1 serves a built page: no hot reload, and no dev-server host check, so a tailnet name can reach it.
  development: process.env.KJME_PROD === "1" ? false : { hmr: true, console: true },
});

console.log(`KJME viewer on ${server.url}`);
