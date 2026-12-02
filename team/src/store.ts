// Reading and writing the team database. Written against the small part of D1 it uses, so tests can run it on
// bun:sqlite. Every function takes `now` so time can be fixed in tests.
import { cardStatus, decide, sampled, wordingOf, type Outcome, type Value, type Vote, type Wording } from "./rule";
import type { Card, Decided, SpotAnswer } from "./types";
import { Stale, Told } from "./http";

export interface Stmt {
  bind(...values: unknown[]): Stmt;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}
export interface Db { prepare(sql: string): Stmt; batch(statements: Stmt[]): Promise<unknown[]> }

/** Who is asking: a helper, Raymond, or the Mac's sync job. */
export type Who = { kind: "helper" | "owner"; email: string; name: string } | { kind: "machine" };

/** How long a card handed out stays with that helper. */
const LEASE_MS = 24 * 60 * 60 * 1000;
/** Practice cards each helper answers before real ones. */
const PRACTICE = 10;
/** The share of practice cards a helper must answer as Raymond ruled to start real checks without him letting them in. */
const PASS = 0.7;
/** The longest wording a helper may type. */
const MAX_WORDING = 200;

/** Book order: the canonical order, or the books a pilot is limited to. */
const CANON = "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
export const bookOrder = (setting: string | undefined): string[] => {
  const list = (setting ?? "").split(/[\s,]+/).map((b) => b.trim().toUpperCase()).filter((b) => CANON.includes(b));
  return list.length ? list : CANON;
};

interface CardRow { id: string; book: string; run: string; kind: string; seq: number; practice: number; body: string; status: string; outcome: string | null }
interface AnswerRow { card_id: string; spot: string; email: string; value: string; reason: string | null; at: string; name?: string | null }

const parse = (r: CardRow): Card => JSON.parse(r.body) as Card;
const iso = (now: number) => new Date(now).toISOString();
const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(",");

// ---- helpers ----------------------------------------------------------------------------------------------

export interface Helper { email: string; name: string; added_at: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The name a helper goes by on rulings: their first name, or with their last initial when another helper (or Raymond)
 * already goes by it, so two people never sign a ruling the same way.
 */
async function nameFor(db: Db, full: string, email: string): Promise<string> {
  const [first = "", ...rest] = full.trim().split(/\s+/);
  if (!first) throw new Told("Add a first name.");
  const taken = new Set([ownerName.current, ...(await db.prepare("SELECT name FROM helpers WHERE removed_at IS NULL AND email <> ?").bind(email).all<{ name: string }>()).results.map((r) => r.name)].map((x) => x.toLowerCase()));
  const last = rest.at(-1), withInitial = last ? `${first} ${last[0]!.toUpperCase()}.` : "";
  const name = [first, withInitial].find((x) => x && !taken.has(x.toLowerCase()));
  if (!name) throw new Told(`Someone on the team already goes by ${withInitial || first}. Add their full name.`);
  return name;
}

export async function addHelper(db: Db, name: string, email: string, now: number): Promise<Helper> {
  const e = email.trim().toLowerCase();
  if (!EMAIL.test(e)) throw new Told("That email doesn't look right.");
  const n = await nameFor(db, name, e);
  await db.prepare(`INSERT INTO helpers (email, name, added_at) VALUES (?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET name = excluded.name, removed_at = NULL`).bind(e, n, iso(now)).run();
  return { email: e, name: n, added_at: iso(now) };
}

export async function removeHelper(db: Db, email: string, now: number): Promise<void> {
  const e = email.trim().toLowerCase();
  await db.batch([
    db.prepare("UPDATE helpers SET removed_at = ? WHERE email = ?").bind(iso(now), e),
    db.prepare("DELETE FROM leases WHERE email = ?").bind(e),
  ]);
}

/** Lets in a helper who finished practice below the bar. */
export const clearHelper = (db: Db, email: string, now: number) =>
  db.prepare("UPDATE helpers SET cleared_at = ? WHERE email = ?").bind(iso(now), email.trim().toLowerCase()).run();

export const findHelper = (db: Db, email: string) =>
  db.prepare("SELECT email, name, added_at FROM helpers WHERE email = ? AND removed_at IS NULL").bind(email.toLowerCase()).first<Helper>();

// ---- upload -----------------------------------------------------------------------------------------------

/**
 * One book's cards from the Mac. New cards are added; open ones whose body changed take the new body; a decided
 * card keeps its decision. An open or hard card the upload no longer has was ruled on the Mac, so it closes. A
 * closed card that comes back reopens. Practice cards are replaced as a set. The cards go in as one JSON parameter,
 * so a whole book is a handful of queries, well under D1's per-request limit.
 */
export async function upload(db: Db, book: string, cards: Card[], now: number): Promise<{ added: number; updated: number; closed: number }> {
  const bad = cards.find((c) => c.book !== book);
  if (bad) throw new Told(`Card ${bad.id} is for ${bad.book}, not ${book}.`);
  const empty = cards.find((c) => !Array.isArray(c.spots) || !c.spots.length);
  if (empty) throw new Told(`Card ${empty.id} has nothing to answer.`);
  const ids = JSON.stringify(cards.map((c) => c.id));
  const clash = await db.prepare("SELECT id, book FROM cards WHERE book <> ? AND id IN (SELECT value FROM json_each(?)) LIMIT 1").bind(book, ids).first<{ id: string; book: string }>();
  if (clash) throw new Told(`Card ${clash.id} is already on the site for ${clash.book}.`);
  const have = new Map((await db.prepare("SELECT id, status, body FROM cards WHERE book = ?").bind(book).all<{ id: string; status: string; body: string }>()).results.map((r) => [r.id, r]));
  const bodies = new Map(cards.map((c) => [c.id, JSON.stringify(c)]));
  // A decided or hard card keeps its decision; an open one takes the new body if it changed; a closed one reopens.
  const writes = cards.filter((c) => { const h = have.get(c.id); return !h || h.status === "closed" || (h.status === "open" && h.body !== bodies.get(c.id)); });
  const gone = [...have.values()].filter((h) => (h.status === "open" || h.status === "hard") && !bodies.has(h.id)).length;
  const rows = JSON.stringify(writes.map((c) => [c.id, c.run, c.kind, c.seq, c.practice ? 1 : 0, bodies.get(c.id)]));
  await db.batch([
    db.prepare(`INSERT INTO cards (id, book, run, kind, seq, practice, body, status, uploaded_at)
      SELECT value ->> 0, ?, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5, 'open', ? FROM json_each(?) WHERE true
      ON CONFLICT(id) DO UPDATE SET run = excluded.run, kind = excluded.kind, seq = excluded.seq, practice = excluded.practice, body = excluded.body,
        status = 'open', outcome = NULL, decided_at = NULL, uploaded_at = excluded.uploaded_at`).bind(book, iso(now), rows),
    db.prepare("UPDATE cards SET status = 'closed' WHERE book = ? AND status IN ('open','hard') AND id NOT IN (SELECT value FROM json_each(?))").bind(book, ids),
  ]);
  // Answers given before the upload may now decide a card whose judge answer changed.
  const changed = JSON.stringify(writes.filter((c) => !c.practice && have.has(c.id)).map((c) => c.id));
  const answered = (await db.prepare("SELECT DISTINCT card_id FROM answers WHERE card_id IN (SELECT value FROM json_each(?))").bind(changed).all<{ card_id: string }>()).results;
  for (const r of answered) await settle(db, r.card_id, now);
  const added = writes.filter((c) => !have.has(c.id)).length;
  return { added, updated: writes.length - added, closed: gone };
}

// ---- handing out cards ------------------------------------------------------------------------------------

/** A card as a helper sees it: no judge answer, and no ruling until they have answered a practice card. */
function forHelper(c: Card): Card {
  return { ...c, spots: c.spots.map(({ key }) => ({ key })), note: undefined };
}

/**
 * How far a person is through practice. The owner has none (practice is his own rulings). Practice ends once a
 * helper has answered a real check, so practice cards uploaded later don't send them back to it.
 */
type Practice = { done: number; total: number; started?: boolean };
async function practiceDone(db: Db, email: string, owner = false): Promise<Practice> {
  if (owner) return { done: 0, total: 0 };
  const count = async (sql: string, ...b: unknown[]) => (await db.prepare(sql).bind(...b).first<{ n: number }>())?.n ?? 0;
  const done = await count(`SELECT COUNT(DISTINCT a.card_id) AS n FROM answers a JOIN cards c ON c.id = a.card_id WHERE c.practice = 1 AND a.email = ?`, email);
  if (await count(`SELECT COUNT(*) AS n FROM answers a JOIN cards c ON c.id = a.card_id WHERE c.practice = 0 AND a.email = ?`, email)) return { done, total: done, started: true };
  const total = Math.min(PRACTICE, await count("SELECT COUNT(*) AS n FROM cards WHERE practice = 1 AND status = 'open'"));
  return { done: Math.min(done, total), total };
}

/**
 * Whether a helper finished practice short of the bar and waits for Raymond. Someone who already answered real checks,
 * or whom Raymond let in, isn't held; nor is anyone when there is no practice.
 */
async function held(db: Db, email: string, p: Practice): Promise<boolean> {
  if (p.started || !p.total || p.done < p.total || (await practiceScore(db, email)) >= Math.ceil(p.total * PASS)) return false;
  return !(await db.prepare("SELECT cleared_at FROM helpers WHERE email = ?").bind(email).first<{ cleared_at: string | null }>())?.cleared_at;
}

/** The helper's name if this answer just finished their practice short of the bar, so Raymond hears once. */
async function justHeld(db: Db, email: string): Promise<string | undefined> {
  const h = await db.prepare("SELECT name FROM helpers WHERE email = ? AND removed_at IS NULL").bind(email).first<{ name: string }>();
  if (!h) return undefined;
  const p = await practiceDone(db, email);
  return p.done === p.total && (await held(db, email, p)) ? h.name : undefined;
}

const lease = (db: Db, id: string, email: string, now: number) =>
  db.prepare("INSERT INTO leases (card_id, email, until) VALUES (?, ?, ?) ON CONFLICT(card_id, email) DO UPDATE SET until = excluded.until").bind(id, email, iso(now + LEASE_MS)).run();

/**
 * The next card for a person: one already handed to them, else a practice card while practice lasts, else a
 * decided card picked to measure agreement, else the first open card in book order nobody else is looking at.
 * With a book, only that book's cards; cards they were holding in other books go back to the others.
 */
export async function next(db: Db, email: string, books: string[], now: number, opts: { owner?: boolean; book?: string } = {}): Promise<{ card: Card; practice: Practice } | { card: null; held: true } | null> {
  const t = iso(now), practice = await practiceDone(db, email, opts.owner);
  if (!opts.owner && (await held(db, email, practice))) return { card: null, held: true };
  if (opts.book) {
    if (!books.includes(opts.book)) return null;
    books = [opts.book];
    await db.prepare("DELETE FROM leases WHERE email = ? AND card_id IN (SELECT id FROM cards WHERE practice = 0 AND book <> ?)").bind(email, opts.book).run();
  }
  const mine = await db.prepare(`SELECT c.* FROM leases l JOIN cards c ON c.id = l.card_id
    WHERE l.email = ? AND l.until > ? AND c.status IN ('open','decided','applied','hard')
      AND (c.practice = 0 OR ?) AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.card_id = c.id AND a.email = l.email)
    ORDER BY c.practice DESC, c.seq LIMIT 1`).bind(email, t, practice.done < practice.total ? 1 : 0).first<CardRow>();
  const hand = async (r: CardRow) => { await lease(db, r.id, email, now); return { card: forHelper(parse(r)), practice }; };
  // A card already handed out keeps its lease: opening the page again doesn't hold it longer.
  if (mine) return { card: forHelper(parse(mine)), practice };

  if (practice.done < practice.total) {
    const p = await db.prepare(`SELECT c.* FROM cards c WHERE c.practice = 1 AND c.status = 'open'
      AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.card_id = c.id AND a.email = ?) ORDER BY c.book, c.seq LIMIT 1`).bind(email).first<CardRow>();
    if (p) return hand(p);
  }

  const inBooks = `c.book IN (${placeholders(books.length)})`;
  const free = `NOT EXISTS (SELECT 1 FROM answers a WHERE a.card_id = c.id AND a.email = ?)
    AND NOT EXISTS (SELECT 1 FROM leases l WHERE l.card_id = c.id AND l.email <> ? AND l.until > ?)`;
  // Decided cards answered by one helper only, a fixed one in five of them, go to a second helper.
  // In reading order: books as listed, then chapter and verse.
  const order = `ORDER BY instr(?, c.book), c.seq`, list = books.join(" ");
  const extras = (await db.prepare(`SELECT c.* FROM cards c WHERE c.practice = 0 AND c.status IN ('decided','applied') AND ${inBooks} AND ${free}
      AND (SELECT COUNT(DISTINCT a.email) FROM answers a WHERE a.card_id = c.id) = 1 ${order} LIMIT 200`).bind(...books, email, email, t, list).all<CardRow>()).results
    .filter((r) => sampled(r.id));
  const pick = extras[0] ?? (await db.prepare(`SELECT c.* FROM cards c WHERE c.practice = 0 AND c.status = 'open' AND ${inBooks} AND ${free} ${order} LIMIT 1`)
    .bind(...books, email, email, t, list).first<CardRow>());
  return pick ? hand(pick) : null;
}

// ---- answering --------------------------------------------------------------------------------------------

const validValue = (v: unknown): v is Value =>
  !!v && typeof v === "object" && (("unsure" in v && (v as { unsure: unknown }).unsure === true) ||
    ("w" in v && ((v as { w: unknown }).w === null || (typeof (v as { w: unknown }).w === "string" && ((v as { w: string }).w.trim() !== "") && (v as { w: string }).w.length <= MAX_WORDING))));

/**
 * Saves a helper's answers to a card's spots, frees the card, and settles it. Answers to a practice card come back
 * with Raymond's ruling to compare. An answer can be changed until the card is decided; after that only a helper
 * who hadn't answered it (a second look, to measure agreement) can add theirs, and a repeat send changes nothing.
 */
export async function answer(db: Db, email: string, cardId: string, answers: SpotAnswer[], now: number):
  Promise<{ status: string; ruled?: { key: string; ruled: Wording | undefined }[]; note?: string; heldNow?: string }> {
  const row = await db.prepare("SELECT * FROM cards WHERE id = ?").bind(cardId).first<CardRow>();
  if (!row) throw new Told("That check is no longer here.");
  const card = parse(row), keys = new Set(card.spots.map((s) => s.key));
  // Spots the card no longer has: it was changed on the Mac while the helper had it open.
  if (answers.some((a) => !keys.has(a.key))) throw new Stale("This check was updated while you had it open. Here it is again.");
  if (!answers.length || answers.some((a) => !validValue(a.value))) throw new Told(`Those answers don't match the check. A wording can be up to ${MAX_WORDING} letters.`);
  const decided = row.status !== "open" && !row.practice;
  if (decided && (await db.prepare("SELECT 1 AS x FROM answers WHERE card_id = ? AND email = ? LIMIT 1").bind(cardId, email).first())) return { status: row.status };
  const before = row.practice ? await db.prepare("SELECT 1 AS x FROM answers WHERE card_id = ? AND email = ? LIMIT 1").bind(cardId, email).first() : null;
  const t = iso(now);
  // Typed wording equal to the KJV words is a vote to keep them.
  const valueOf = (a: SpotAnswer): Value => ("w" in a.value ? { w: wordingOf(a.value.w, a.key.slice(a.key.indexOf("|") + 1)) ?? null } : a.value);
  await db.batch([
    ...answers.map((a) => db.prepare(`INSERT INTO answers (card_id, spot, email, value, reason, at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(card_id, spot, email) DO UPDATE SET value = excluded.value, reason = excluded.reason, at = CASE WHEN ? THEN answers.at ELSE excluded.at END`)
      .bind(cardId, a.key, email, JSON.stringify(valueOf(a)), a.reason?.trim().slice(0, 500) || null, t, decided ? 1 : 0)),
    db.prepare("DELETE FROM leases WHERE card_id = ? AND email = ?").bind(cardId, email),
  ]);
  if (row.practice) {
    const heldNow = before ? undefined : await justHeld(db, email);
    return { status: "practice", ruled: card.spots.map((s) => ({ key: s.key, ruled: s.ruled })), note: card.note, ...(heldNow ? { heldNow } : {}) };
  }
  return { status: decided ? row.status : await settle(db, cardId, now) };
}

const ownerName = { current: "Raymond" };
export const setOwnerName = (n: string | undefined) => { if (n) ownerName.current = n; };

/** Each spot's votes in answer order, with names. A removed helper's answers no longer count; Raymond has no row. */
async function votes(db: Db, cardId: string): Promise<Map<string, Vote[]>> {
  const rows = (await db.prepare(`SELECT a.spot, a.email, a.value, a.at, h.name FROM answers a LEFT JOIN helpers h ON h.email = a.email
    WHERE a.card_id = ? AND h.removed_at IS NULL ORDER BY a.at, a.rowid`).bind(cardId).all<AnswerRow>()).results;
  const out = new Map<string, Vote[]>();
  for (const r of rows) out.set(r.spot, [...(out.get(r.spot) ?? []), { name: r.name ?? ownerName.current, value: JSON.parse(r.value) as Value }]);
  return out;
}

/** The wordings a spot offers, so a matching typed one is saved as listed. */
function listed(card: Card, key: string): Wording[] {
  const spots = (card.view as { spots?: { key: string; options?: { wording: Wording }[] }[] } | undefined)?.spots;
  return (spots?.find((s) => s.key === key)?.options ?? []).map((o) => o.wording);
}

/** Runs the rule over an open card and records the outcome once every spot is settled. */
async function settle(db: Db, cardId: string, now: number): Promise<string> {
  const row = await db.prepare("SELECT * FROM cards WHERE id = ?").bind(cardId).first<CardRow>();
  if (!row || row.status !== "open" || row.practice) return row?.status ?? "gone";
  const card = parse(row), by = await votes(db, cardId);
  const outcomes = card.spots.map((s) => decide(s.judge, by.get(s.key) ?? [], listed(card, s.key)));
  const status = cardStatus(outcomes);
  if (status === "open") return status;
  const record = Object.fromEntries(card.spots.map((s, i) => [s.key, outcomes[i]]));
  await db.prepare("UPDATE cards SET status = ?, outcome = ?, decided_at = ? WHERE id = ? AND status = 'open'")
    .bind(status, JSON.stringify(record), iso(now), cardId).run();
  return status;
}

/** Raymond's ruling on a card, final whatever helpers said: used for hard cards, or to overrule. */
export async function rule(db: Db, cardId: string, answers: { key: string; w: Wording }[], now: number): Promise<void> {
  const row = await db.prepare("SELECT * FROM cards WHERE id = ?").bind(cardId).first<CardRow>();
  if (!row || row.practice) throw new Told("That check is no longer here.");
  const card = parse(row), given = new Map(answers.map((a) => [a.key, a.w]));
  if (card.spots.some((s) => !given.has(s.key))) throw new Told("Answer every spot on the card.");
  const record: Record<string, Outcome> = Object.fromEntries(card.spots.map((s) =>
    [s.key, { status: "decided", wording: given.get(s.key)!, by: [ownerName.current], judge: s.judge !== undefined && s.judge === given.get(s.key) }]));
  await db.prepare("UPDATE cards SET status = 'decided', outcome = ?, decided_at = ?, applied_at = NULL WHERE id = ?").bind(JSON.stringify(record), iso(now), cardId).run();
}

// ---- the Mac's side ---------------------------------------------------------------------------------------

/** Decided cards not yet saved as rulings on the Mac. */
export async function decidedCards(db: Db, limit = 200): Promise<Decided[]> {
  const rows = (await db.prepare("SELECT * FROM cards WHERE status = 'decided' AND practice = 0 ORDER BY decided_at LIMIT ?").bind(limit).all<CardRow>()).results;
  return rows.map((r) => {
    const card = parse(r), out = JSON.parse(r.outcome ?? "{}") as Record<string, Outcome>;
    return {
      id: r.id, book: r.book, run: r.run, kind: card.kind,
      spots: card.spots.map((s) => { const o = out[s.key]; return o?.status === "decided" ? { key: s.key, wording: o.wording, by: o.by } : { key: s.key, wording: null, by: [] }; }),
    };
  });
}

/** Marks cards saved as rulings on the Mac. Only decided cards move, so a card reopened meanwhile isn't lost. */
export async function markApplied(db: Db, ids: string[], now: number): Promise<void> {
  for (let i = 0; i < ids.length; i += 50) {
    await db.batch(ids.slice(i, i + 50).map((id) => db.prepare("UPDATE cards SET status = 'applied', applied_at = ? WHERE id = ? AND status = 'decided'").bind(iso(now), id)));
  }
}

/** Decided cards the Mac couldn't save (the wording no longer fits the text): they go to Raymond as hard cards. */
export async function markFailed(db: Db, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 50) {
    await db.batch(ids.slice(i, i + 50).map((id) => db.prepare("UPDATE cards SET status = 'hard' WHERE id = ? AND status = 'decided'").bind(id)));
  }
}

// ---- what people see --------------------------------------------------------------------------------------

/**
 * When the person's day began, from their clock's offset in minutes (as `getTimezoneOffset` gives it), else UTC's.
 */
export function dayStart(now: number, offset = 0): string {
  const o = Number.isFinite(offset) && Math.abs(offset) <= 840 ? offset : 0, local = now - o * 60_000;
  return iso(local - (local % 86_400_000) + o * 60_000);
}

/** A person's counts (today, all time, practice), the book they last checked in, and whether practice holds them. */
export async function me(db: Db, email: string, now: number, owner = false, offset = 0) {
  const day = dayStart(now, offset), practice = await practiceDone(db, email, owner);
  const q = (where: string, ...b: unknown[]) => db.prepare(`SELECT COUNT(DISTINCT a.card_id) AS n FROM answers a JOIN cards c ON c.id = a.card_id WHERE a.email = ? AND c.practice = 0 ${where}`).bind(email, ...b).first<{ n: number }>();
  const last = await db.prepare(`SELECT c.book FROM answers a JOIN cards c ON c.id = a.card_id WHERE a.email = ? AND c.practice = 0 ORDER BY a.at DESC LIMIT 1`).bind(email).first<{ book: string }>();
  return {
    today: (await q("AND a.at >= ?", day))?.n ?? 0, total: (await q(""))?.n ?? 0, book: last?.book,
    practice: { done: practice.done, total: practice.total, score: await practiceScore(db, email) },
    held: !owner && (await held(db, email, practice)),
  };
}

/** How many practice cards a helper answered the way Raymond ruled. */
async function practiceScore(db: Db, email: string): Promise<number> {
  const rows = (await db.prepare(`SELECT a.card_id, a.spot, a.value, c.body FROM answers a JOIN cards c ON c.id = a.card_id WHERE c.practice = 1 AND a.email = ?`).bind(email).all<AnswerRow & { body: string }>()).results;
  const byCard = new Map<string, boolean>();
  for (const r of rows) {
    const ruled = (JSON.parse(r.body) as Card).spots.find((s) => s.key === r.spot)?.ruled, v = JSON.parse(r.value) as Value;
    const ok = "w" in v && ruled !== undefined && decide(ruled, [{ name: "x", value: v }]).status === "decided";
    byCard.set(r.card_id, (byCard.get(r.card_id) ?? true) && ok);
  }
  return [...byCard.values()].filter(Boolean).length;
}

/** Cards per book by state, for the progress page and the helper's home screen. */
export async function progress(db: Db) {
  const rows = (await db.prepare("SELECT book, status, COUNT(*) AS n FROM cards WHERE practice = 0 GROUP BY book, status").all<{ book: string; status: string; n: number }>()).results;
  const books: Record<string, Record<string, number>> = {};
  for (const r of rows) (books[r.book] ??= {})[r.status] = r.n;
  return books;
}

/** How many people checked in each book in the last week, or hold a card there now, so helpers can spread out. */
export async function active(db: Db, now: number): Promise<Record<string, number>> {
  const rows = (await db.prepare(`SELECT book, COUNT(DISTINCT email) AS n FROM (
      SELECT c.book, a.email FROM answers a JOIN cards c ON c.id = a.card_id WHERE c.practice = 0 AND a.at >= ?
      UNION SELECT c.book, l.email FROM leases l JOIN cards c ON c.id = l.card_id WHERE c.practice = 0 AND l.until > ?
    ) GROUP BY book`).bind(iso(now - 7 * 24 * 60 * 60 * 1000), iso(now)).all<{ book: string; n: number }>()).results;
  return Object.fromEntries(rows.map((r) => [r.book, r.n]));
}

/** Each helper with how much they answered and how often the final answer matched theirs. */
export async function team(db: Db, now: number) {
  const helpers = (await db.prepare("SELECT email, name, added_at FROM helpers WHERE removed_at IS NULL ORDER BY added_at").all<Helper>()).results;
  const rows = (await db.prepare(`SELECT a.email, a.spot, a.value, c.outcome FROM answers a JOIN cards c ON c.id = a.card_id
    WHERE c.practice = 0 AND c.outcome IS NOT NULL`).all<AnswerRow & { outcome: string }>()).results;
  const agree = new Map<string, { same: number; of: number }>();
  for (const r of rows) {
    const o = (JSON.parse(r.outcome) as Record<string, Outcome>)[r.spot], v = JSON.parse(r.value) as Value;
    if (o?.status !== "decided" || !("w" in v)) continue;
    const t = agree.get(r.email) ?? { same: 0, of: 0 };
    t.of++; if (decide(o.wording, [{ name: "x", value: v }]).status === "decided") t.same++;
    agree.set(r.email, t);
  }
  return Promise.all(helpers.map(async (h) => ({ ...h, ...(await me(db, h.email, now)), agreement: agree.get(h.email) ?? { same: 0, of: 0 } })));
}

/** Cards no rule could decide, with every answer and reason, for Raymond. */
export async function hardCards(db: Db) {
  const rows = (await db.prepare("SELECT * FROM cards WHERE status = 'hard' ORDER BY book, seq").all<CardRow>()).results;
  if (!rows.length) return [];
  const ans = (await db.prepare(`SELECT a.*, h.name FROM answers a JOIN cards c ON c.id = a.card_id AND c.status = 'hard'
    LEFT JOIN helpers h ON h.email = a.email ORDER BY a.at, a.rowid`).all<AnswerRow>()).results;
  return rows.map((r) => ({
    card: parse(r),
    // Decided by the team, but the Mac couldn't fit the wording into the text: only the viewer can rule it.
    unsaved: r.outcome !== null && Object.values(JSON.parse(r.outcome) as Record<string, Outcome>).every((o) => o.status === "decided"),
    answers: ans.filter((a) => a.card_id === r.id).map((a) => ({ spot: a.spot, name: a.name ?? ownerName.current, value: JSON.parse(a.value) as Value, reason: a.reason })),
  }));
}
