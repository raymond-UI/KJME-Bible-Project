import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

export function readJson<T = any>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Write through a temp file and rename, so a reader never sees half a file and a crash never leaves one. */
export function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === "EPERM"; } };
const held = new Set<string>();

/**
 * Take `<path>.lock` for the rest of this process, so two runs cannot overwrite each other's copy of a shared
 * file. A lock left by a process that has exited is taken over. Throws if a live process holds it.
 */
export function holdLock(path: string): void {
  const lock = `${path}.lock`;
  if (held.has(lock)) return;
  mkdirSync(dirname(lock), { recursive: true });
  for (let tries = 0; tries < 2; tries++) {
    try {
      const fd = openSync(lock, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      held.add(lock);
      process.on("exit", () => rmSync(lock, { force: true }));
      return;
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
      const pid = Number(readFileSync(lock, "utf8"));
      if (pid && pid !== process.pid && alive(pid)) throw new Error(`${path} is in use by process ${pid}; wait for it to finish`);
      rmSync(lock, { force: true });
    }
  }
  throw new Error(`could not lock ${path}`);
}

/**
 * Take `<path>.lock` like `holdLock`, but wait for a live holder to finish (up to `ms`) instead of failing at once.
 * The viewer and the team sync both save rulings; each waits its turn rather than one of them failing.
 */
export function waitLock(path: string, ms = 120_000, pause = 250): void {
  const until = Date.now() + ms;
  for (;;) {
    try { return holdLock(path); } catch (e) {
      if (!/is in use/.test(String(e)) || Date.now() > until) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pause);
    }
  }
}

export function appendJsonl(path: string, record: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(record) + "\n");
}

export function readJsonl<T = any>(path: string): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export function now(): string {
  return new Date().toISOString();
}

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

/** Deterministic shuffle (mulberry32), so anonymized labels are reproducible from the seed. */
export function seededShuffle<T>(items: T[], seed: string): T[] {
  let h = parseInt(sha256(seed).slice(0, 8), 16);
  const rand = () => {
    h |= 0; h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The first JSON object in `body` from `start`, as text, with any closing bracket that matches nothing open dropped
 * (a model sometimes writes `"summary":"..."]`). Null if the object never closes. */
function firstObject(body: string, start: number): string | null {
  const open: string[] = [];
  let out = "";
  for (let i = start; i < body.length; i++) {
    if (body[i] === '"') { const end = stringEnd(body, i); out += body.slice(i, end); i = end - 1; continue; }
    const ch = closes(open, body[i]!);
    out += ch;
    if (ch && !open.length) return out;
  }
  return null;
}

/** The index just past the JSON string opening at `i` (or the end of the text). */
function stringEnd(body: string, i: number): number {
  for (let j = i + 1; j < body.length; j++) {
    if (body[j] === "\\") j++;
    else if (body[j] === '"') return j + 1;
  }
  return body.length;
}

const PAIR: Record<string, string> = { "}": "{", "]": "[" };

/** One character outside strings, tracked against the open brackets; "" for a closer that matches nothing open. */
function closes(open: string[], ch: string): string {
  if (ch === "{" || ch === "[") open.push(ch);
  else if (PAIR[ch]) { if (open[open.length - 1] !== PAIR[ch]) return ""; open.pop(); }
  return ch;
}

/** Extract the first JSON object from model text (tolerates code fences, leading prose and a stray closing bracket). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf("{");
  if (start < 0) throw new Error("no JSON object in response");
  const obj = firstObject(body, start);
  if (!obj) throw new Error("unterminated JSON object in response");
  return JSON.parse(obj);
}

export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Runs at most `n` of the functions handed to it at once; the rest wait their turn, first come first served. */
export type Limiter = <T>(f: () => Promise<T>) => Promise<T>;

export function limiter(n: number): Limiter {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (f) => {
    if (active < n) active++;
    else await new Promise<void>((go) => waiting.push(go));
    try { return await f(); }
    finally { const next = waiting.shift(); if (next) next(); else active--; }
  };
}

export function loadEnv(path: string): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

export function stripFrontmatter(md: string): { meta: Record<string, string>; body: string } {
  const m = md.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: md };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2];
  }
  return { meta, body: md.slice(m[0].length) };
}
