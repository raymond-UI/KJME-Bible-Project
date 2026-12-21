// The review team's API. Helpers fetch a check and answer it; Raymond manages helpers and rules hard cards; the
// Mac uploads cards and pulls decided ones. Everything else is the helper screen, served from public/.
import { identity, type AuthEnv } from "./auth";
import { active, addHelper, answer, bookOrder, decidedCards, findHelper, hardCards, leftFor, markApplied, markFailed, me, next, practiceCards, progress, removeHelper, rule, setOwnerName, setSharing, team, upload, type Db, type Who } from "./store";
import type { Card, SpotAnswer } from "./types";
import { readBooks, readChapter, uploadText } from "./read";
import { accept, applicants, settle } from "./apply";
import { crossSite, failure, json, Told } from "./http";

export interface Env extends AuthEnv {
  DB: Db;
  /** Books helpers work through, in order (e.g. "JER" for the pilot). Empty means every book in canonical order. */
  BOOK_ORDER?: string;
  ASSETS?: { fetch(req: Request): Promise<Response> };
}

const BOOK = /^[0-9A-Z]{3}$/;
const fail = (status: number, error: string) => json({ error }, status);

async function who(req: Request, env: Env, now: number, fetcher?: typeof fetch): Promise<Who | null> {
  const id = await identity(req, env, now, fetcher);
  if (!id) return null;
  if ("machine" in id) return env.MACHINE_CLIENT_ID && id.machine === env.MACHINE_CLIENT_ID ? { kind: "machine" } : null;
  if (env.OWNER_EMAIL && id.email === env.OWNER_EMAIL.toLowerCase()) return { kind: "owner", email: id.email, name: env.OWNER_NAME || "Raymond", share: true };
  const h = await findHelper(env.DB, id.email);
  return h ? { kind: "helper", email: h.email, name: h.name, share: h.can_share === 1 } : null;
}

async function read<T>(req: Request): Promise<Partial<T>> {
  try { return ((await req.json()) ?? {}) as Partial<T>; } catch { throw new Told("That request wasn't readable."); }
}

interface Ctx { req: Request; env: Env; db: Db; url: URL; now: number; email: string; name: string; owner: boolean; share: boolean }
type Route = (c: Ctx) => Promise<Response>;
/** Who may call a route: anyone signed in as a person, Raymond, or Raymond and the Mac. */
type Gate = "person" | "owner" | "sync";

const ROUTES: Record<string, [Gate, Route]> = {
  "GET /api/me": ["person", async (c) => json({ name: c.name, owner: c.owner, share: c.share, ...(await me(c.db, c.email, c.now, c.owner, Number(c.url.searchParams.get("tz") ?? 0))) })],
  "GET /api/practice": ["person", async (c) => json(await practiceCards(c.db, c.email, c.owner))],
  "GET /api/next": ["person", async (c) => {
    const book = new URL(c.req.url).searchParams.get("book")?.toUpperCase() || undefined;
    return json((await next(c.db, c.email, bookOrder(c.env.BOOK_ORDER), c.now, { owner: c.owner, book })) ?? { card: null });
  }],
  "POST /api/answer": ["person", async (c) => {
    const b = await read<{ card: string; answers: SpotAnswer[] }>(c.req);
    if (typeof b.card !== "string" || !Array.isArray(b.answers)) return fail(400, "Those answers don't match the check.");
    return json(await answer(c.db, c.email, b.card, b.answers, c.now));
  }],
  "GET /api/read": ["person", async (c) => {
    const book = (c.url.searchParams.get("book") ?? "").toUpperCase(), ch = Number(c.url.searchParams.get("ch"));
    if (!BOOK.test(book) || !Number.isInteger(ch) || ch < 1) return fail(400, "Say which book and chapter.");
    return json(await readChapter(c.db, c.email, book, ch));
  }],
  "GET /api/read/books": ["person", async (c) => json({ books: await readBooks(c.db, c.email) })],
  "GET /api/progress": ["person", async (c) => json({ books: await progress(c.db), left: await leftFor(c.db, c.email, c.now), active: await active(c.db, c.now), order: bookOrder(c.env.BOOK_ORDER) })],

  "GET /api/team": ["owner", async (c) => json({ helpers: await team(c.db, c.now) })],
  "POST /api/helpers": ["owner", async (c) => {
    const b = await read<{ name: string; email: string }>(c.req);
    return json(await addHelper(c.db, String(b.name ?? ""), String(b.email ?? ""), c.now));
  }],
  "PATCH /api/helpers": ["owner", async (c) => {
    const b = await read<{ email: string; share: boolean }>(c.req);
    if (typeof b.email !== "string" || typeof b.share !== "boolean") return fail(400, "Say which helper, and whether they can share.");
    await setSharing(c.db, b.email, b.share);
    return json({ ok: true });
  }],
  "DELETE /api/helpers": ["owner", async (c) => { await removeHelper(c.db, c.url.searchParams.get("email") ?? "", c.now); return json({ ok: true }); }],
  "GET /api/applicants": ["owner", async (c) => json({ applicants: await applicants(c.db) })],
  "POST /api/applicants/add": ["owner", async (c) => json(await accept(c.db, String((await read<{ email: string }>(c.req)).email ?? ""), c.now))],
  "DELETE /api/applicants": ["owner", async (c) => { await settle(c.db, c.url.searchParams.get("email") ?? "", "dismissed", c.now); return json({ ok: true }); }],
  "GET /api/hard": ["owner", async (c) => json({ cards: await hardCards(c.db) })],
  "POST /api/rule": ["owner", async (c) => {
    const b = await read<{ card: string; answers: { key: string; w: string | null }[] }>(c.req);
    await rule(c.db, String(b.card), Array.isArray(b.answers) ? b.answers : [], c.now);
    return json({ ok: true });
  }],

  "POST /api/sync/cards": ["sync", async (c) => {
    const b = await read<{ book: string; cards: Card[] }>(c.req);
    if (!BOOK.test(String(b.book)) || !Array.isArray(b.cards)) return fail(400, "Send a book code and its cards.");
    return json(await upload(c.db, String(b.book), b.cards, c.now));
  }],
  "POST /api/sync/text": ["sync", async (c) => {
    const b = await read<{ book: string; chapters: unknown[] }>(c.req);
    if (!BOOK.test(String(b.book)) || !Array.isArray(b.chapters)) return fail(400, "Send a book code and its chapters.");
    return json(await uploadText(c.db, String(b.book), b.chapters));
  }],
  "GET /api/sync/decided": ["sync", async (c) => json({ cards: await decidedCards(c.db) })],
  "POST /api/sync/applied": ["sync", async (c) => {
    const b = await read<{ ids: string[] }>(c.req);
    await markApplied(c.db, Array.isArray(b.ids) ? b.ids.map(String) : [], c.now);
    return json({ ok: true });
  }],
  "POST /api/sync/failed": ["sync", async (c) => {
    const b = await read<{ ids: string[] }>(c.req);
    await markFailed(c.db, Array.isArray(b.ids) ? b.ids.map(String) : []);
    return json({ ok: true });
  }],
};

const allowed = (gate: Gate, w: Who) => (gate === "sync" ? w.kind !== "helper" : gate === "owner" ? w.kind === "owner" : w.kind !== "machine");


/** Handles one API request. `now` and `fetcher` are passed in by tests. */
export async function api(req: Request, env: Env, now = Date.now(), fetcher?: typeof fetch): Promise<Response> {
  const url = new URL(req.url);
  setOwnerName(env.OWNER_NAME);
  if (crossSite(req, url)) return fail(403, "Wrong site.");
  const w = await who(req, env, now, fetcher);
  if (!w) return fail(403, "That email doesn't have access. Ask Raymond to add you.");
  const route = ROUTES[`${req.method} ${url.pathname}`];
  if (!route || !allowed(route[0], w)) return fail(404, "Not found");
  const person = w.kind === "machine" ? { email: "", name: "", share: false } : w;
  try {
    return await route[1]({ req, env, db: env.DB, url, now, email: person.email, name: person.name, share: person.share, owner: w.kind === "owner" });
  } catch (e) {
    return failure(e);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (new URL(req.url).pathname.startsWith("/api/")) return api(req, env);
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
  },
};
