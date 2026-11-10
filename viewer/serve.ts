// Dev server: the app with hot reload, the exported book data from public/, and saving decisions through the harness.
// Saving runs the harness on this machine, so it is only offered to this machine (KJME_ALLOW_LAN=1 opens it to the LAN).
import index from "./index.html";
import { listenHost, sameOrigin, saveReply, staleRun, validSave, type ResolveBody } from "./src/save";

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
  if (!validSave(body)) return new Response("Send {run, batch, answers}.", { status: 400 });
  const stale = staleRun(await manifestBooks(), body);
  return stale ? new Response(stale, { status: 409 }) : null;
}

/** Write the answers into the run, then re-export its book for the viewer; the export is skipped if the resolve failed. */
async function resolveAndExport({ run, batch, answers }: ResolveBody): Promise<{ status: number; body: string }> {
  const resolveErr = await harness(["resolve", "--run", run, "--batch", batch, "--answers", JSON.stringify(answers)]);
  return saveReply(resolveErr, resolveErr ? null : await harness(["export-viewer", "--run", run]));
}

/** One save at a time: two harness processes on one run would overwrite each other's record. */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f, f); queue = p.catch(() => {}); return p; };

/** Resolve one escalated passage with the reader's answers, then re-export its book. */
async function resolveDecision(req: Request): Promise<Response> {
  if (!allowed(req)) return new Response("Saving is only open to this machine.", { status: 403 });
  if (!sameOrigin(req.headers.get("origin"), req.headers.get("host"))) return new Response("Saving is only open to pages served here.", { status: 403 });
  const body = await req.json().catch(() => null);
  const refused = await refusal(body);
  if (refused) return refused;
  const r = await serial(() => resolveAndExport(body as ResolveBody));
  return new Response(r.body, { status: r.status });
}

const server: Bun.Server<undefined> = Bun.serve({
  port,
  hostname: listenHost(process.env),
  routes: {
    "/": index,
    "/api/live": (req): Response => Response.json({ send: allowed(req) }),
    "/api/resolve": { POST: resolveDecision },
    "/data/*": async (req) => {
      const name = decodeURIComponent(new URL(req.url).pathname.slice("/data/".length));
      if (!/^[\w.-]+\.json$/.test(name)) return new Response("Not found", { status: 404 });
      const f = Bun.file(`${import.meta.dir}/public/data/${name}`);
      return (await f.exists()) ? new Response(f, { headers: { "Cache-Control": "no-cache" } }) : new Response("Not found", { status: 404 });
    },
  },
  development: { hmr: true, console: true },
});

console.log(`KJME viewer on ${server.url}`);
