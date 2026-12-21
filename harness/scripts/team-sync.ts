#!/usr/bin/env bun
// Keeps the review team's site and the runs in step. First it saves every card the team decided, through the same
// harness commands the viewer uses, and re-exports those books (one whose wording no longer fits the text goes to
// Raymond's hard cards instead); then it uploads each book's open cards, which also
// closes any card Raymond has since ruled himself, and each book's draft text for reading it whole.
//
//   bun scripts/team-sync.ts [--site https://review.example.org] [--books JER,ISA] [--dry] [--all]
//
// The site comes from --site or KJME_TEAM_URL. Signing in uses the Access service token in harness/.env
// (KJME_TEAM_CLIENT_ID, KJME_TEAM_CLIENT_SECRET); a local `wrangler dev` needs none. --dry builds the cards and
// prints the counts, and touches neither the site nor the runs. --all sends every book, changed or not.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyArgs, bookText, decidedBy, firstError, savedAs, teamCards, type BookData, type Decided, type Saved } from "../src/team.js";
import { loadEnv } from "../src/util.js";

const HARNESS = join(import.meta.dir, ".."), DATA = join(HARNESS, "..", "viewer", "public", "data");
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
loadEnv(join(HARNESS, ".env"));
const SITE = (arg("site") ?? process.env.KJME_TEAM_URL ?? "").replace(/\/$/, "");
const DRY = process.argv.includes("--dry"), FORCE = process.argv.includes("--all");
if (!SITE && !DRY) throw new Error("Give --site or set KJME_TEAM_URL.");
const WANT = arg("books")?.toUpperCase().split(",");

const headers: Record<string, string> = { "content-type": "application/json" };
if (process.env.KJME_TEAM_CLIENT_ID) {
  headers["cf-access-client-id"] = process.env.KJME_TEAM_CLIENT_ID;
  headers["cf-access-client-secret"] = process.env.KJME_TEAM_CLIENT_SECRET ?? "";
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${SITE}${path}`, { method, headers, redirect: "manual", ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return (await r.json()) as T;
}

const manifest = (JSON.parse(readFileSync(join(DATA, "index.json"), "utf8")) as { books: { code: string; run: string; file: string }[] }).books
  .filter((b) => !WANT || WANT.includes(b.code));
const bookData = (file: string): BookData => JSON.parse(readFileSync(join(DATA, file), "utf8")) as BookData;

function harness(args: string[]): { ok: boolean; out: string } {
  const p = Bun.spawnSync([process.execPath, "src/cli.ts", ...args], { cwd: HARNESS, stdout: "pipe", stderr: "pipe" });
  return { ok: p.exitCode === 0, out: `${p.stdout.toString()}${p.stderr.toString()}`.trim() };
}

const SAID: Record<Saved, string> = { saved: "saved", ruled: "already ruled on the Mac:", failed: "! to Raymond:", retry: "! will retry" };

/** Saves one decided card and says how it went. */
function save(d: Decided): Saved | "skip" {
  const book = manifest.find((b) => b.run === d.run);
  if (!book) { console.log(`skip ${d.id}: run ${d.run} isn't exported here`); return "skip"; }
  const r = harness(applyArgs(d, bookData(book.file)));
  const how = savedAs(r.ok, r.out);
  console.log(`${SAID[how]} ${d.id}${how === "saved" ? ` (${decidedBy(d)})` : how === "ruled" ? "" : `: ${firstError(r.out)}`}`);
  return how;
}

/**
 * Saves the team's decided cards and re-exports their books. A card Raymond already ruled in the viewer counts as
 * saved, since his ruling stands; one whose wording no longer fits the text goes to his hard cards on the site.
 */
async function applyDecided(): Promise<void> {
  const { cards } = await call<{ cards: Decided[] }>("GET", "/api/sync/decided");
  const results = cards.map((d) => ({ id: d.id, run: d.run, how: save(d) }));
  const done = results.filter((r) => r.how === "saved" || r.how === "ruled");
  // "ruled" too: a run that saved cards but stopped before marking them comes back as ruled, still unexported.
  for (const run of new Set(done.map((r) => r.run))) reexport(run);
  const failed = results.filter((r) => r.how === "failed").map((r) => r.id);
  await call("POST", "/api/sync/applied", { ids: done.map((r) => r.id) });
  await call("POST", "/api/sync/failed", { ids: failed });
  console.log(`Decided: ${cards.length}, saved ${done.length}, sent to Raymond ${failed.length}, left to retry ${results.filter((r) => r.how === "retry").length}.`);
}

function reexport(run: string): void {
  const r = harness(["export-viewer", "--run", run]);
  if (!r.ok) console.log(`! export ${run}: ${firstError(r.out)}`);
}

// What each book's cards looked like at its last upload. A book whose cards haven't changed isn't sent again, since
// every upload reads that book's cards on the site; it is still sent once a day, in case the site lost something.
const STATE = join(HARNESS, "runs", "team-sync-state.json"), DAY = 24 * 60 * 60 * 1000;
const sent: Record<string, { hash: string; at: number }> = existsSync(STATE) && !FORCE ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const remember = () => { mkdirSync(join(HARNESS, "runs"), { recursive: true }); writeFileSync(STATE, JSON.stringify(sent, null, 2)); };

const fresh = (code: string, hash: string) => { const last = sent[code]; return last?.hash === hash && Date.now() - last.at < DAY; };
const report = (code: string, r: { added: number; updated: number; closed: number }) =>
  r.added + r.closed > 0 && console.log(`${code}: ${r.added} new, ${r.updated} updated, ${r.closed} closed`);
const counts = (code: string, cards: { practice?: boolean }[]) =>
  console.log(`${code}: ${cards.filter((c) => !c.practice).length} cards, ${cards.filter((c) => c.practice).length} practice`);

const hashOf = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

async function uploadBook(code: string, file: string): Promise<void> {
  const data = bookData(file), cards = teamCards(data, code);
  if (DRY) return counts(code, cards);
  await uploadText(code, data);
  const hash = hashOf(cards);
  if (fresh(code, hash)) return;
  const r = await call<{ added: number; updated: number; closed: number }>("POST", "/api/sync/cards", { book: code, cards });
  sent[code] = { hash, at: Date.now() }; remember();
  report(code, r);
}

/** The book's draft text, for reading it whole on the site. Sent only when it changed, or once a day. */
async function uploadText(code: string, data: BookData): Promise<void> {
  const chapters = bookText(data as Parameters<typeof bookText>[0]), hash = hashOf(chapters), key = `text:${code}`;
  if (!chapters.length || fresh(key, hash)) return;
  await call("POST", "/api/sync/text", { book: code, chapters });
  sent[key] = { hash, at: Date.now() }; remember();
}

if (!DRY) await applyDecided();
for (const b of manifest) if (existsSync(join(DATA, b.file))) await uploadBook(b.code, b.file);
