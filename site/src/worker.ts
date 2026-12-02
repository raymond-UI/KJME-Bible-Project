// kjmebible.com: the public reader (static files in public/) and one endpoint, "Become a reviewer".
// Requests go into the review site's database, where Raymond adds people as helpers or lets them go.
import { apply, sender, tidy } from "../../team/src/apply";
import { crossSite, json } from "../../team/src/http";
import type { Db } from "../../team/src/store";

export interface Env {
  DB: Db;
  ASSETS?: { fetch(req: Request): Promise<Response> };
}

export async function join(req: Request, env: Env, now = Date.now()): Promise<Response> {
  if (crossSite(req, new URL(req.url))) return json({ error: "Wrong site." }, 403);
  let b: Record<string, unknown>;
  try { b = ((await req.json()) ?? {}) as Record<string, unknown>; } catch { return json({ error: "That request wasn't readable." }, 400); }
  // A field people never see: only a script fills it in. It gets the same answer, and nothing is saved.
  if (String(b.website ?? "").trim()) return json({ ok: true });
  try {
    const a = tidy(b);
    await apply(env.DB, a, await sender(req.headers.get("cf-connecting-ip") ?? "local", now), now);
    return json({ ok: true });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "That didn't send." }, 400);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === "/api/join") return req.method === "POST" ? join(req, env) : json({ error: "Not found" }, 404);
    if (pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
  },
};
