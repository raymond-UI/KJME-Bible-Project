// Reading a book whole: each book's draft text from the Mac, and the words still open in a chapter, so a person can
// read a chapter and answer what is marked in it, one word at a time, through the same answers as a check.
import { decide, type Outcome, type Value, type Vote } from "./rule";
import type { Card } from "./types";
import { listed, parse, votes, type CardRow, type Db } from "./store";
import { Told } from "./http";

/** A chapter's verses as [verse number, text]. */
type Verses = [number, string][];
interface Chapter { ch: number; verses: Verses }

const isVerse = (v: unknown): v is [number, string] => Array.isArray(v) && v.length === 2 && Number.isInteger(v[0]) && typeof v[1] === "string";
const isChapter = (c: unknown): c is Chapter =>
  !!c && typeof c === "object" && Number.isInteger((c as Chapter).ch) && (c as Chapter).ch > 0 && Array.isArray((c as Chapter).verses) && (c as Chapter).verses.every(isVerse);

/** One book's text from the Mac. It replaces what the site had for the book. */
export async function uploadText(db: Db, book: string, chapters: unknown[]): Promise<{ chapters: number }> {
  if (!chapters.length || !chapters.every(isChapter)) throw new Told(`Send ${book}'s chapters, each with its verses.`);
  const rows = JSON.stringify(chapters.map((c) => [c.ch, JSON.stringify(c.verses)]));
  await db.batch([
    db.prepare("DELETE FROM chapters WHERE book = ?").bind(book),
    db.prepare("INSERT INTO chapters (book, ch, verses) SELECT ?, value ->> 0, value ->> 1 FROM json_each(?)").bind(book, rows),
  ]);
  return { chapters: chapters.length };
}

/** Where a spot's key says it is: "MAT.6.10|in earth" is Matthew 6, verse 10. */
const placeOf = (key: string) => { const [book = "", ch = "0", v = "0"] = key.slice(0, key.indexOf("|")).split("."); return { book, ch: Number(ch), v: Number(v) }; };

/** A word open in a chapter, as the read page shows it: the check it is on, what is asked, and the person's answer. */
export interface ReadSpot { card: string; kind: string; question: string; context?: string; spot: unknown; v: number; mine?: { value: Value; reason?: string } }

interface View { question?: string; context?: string; spots?: { key: string }[] }

type Answered = NonNullable<ReadSpot["mine"]>;
type Mine = Map<string, Answered>;

/** A check's words in one chapter that the rule hasn't settled, with this person's answers. */
function openIn(card: Card, by: Map<string, Vote[]>, mine: Mine, book: string, ch: number): ReadSpot[] {
  const view = (card.view ?? {}) as View;
  return card.spots.flatMap((s) => {
    const at = placeOf(s.key), shown = view.spots?.find((x) => x.key === s.key);
    const open = at.book === book && at.ch === ch && decide(s.judge, by.get(s.key) ?? [], listed(card, s.key)).status === "open";
    return open && shown ? [spotOf(card, view, shown, at.v, mine.get(`${card.id} ${s.key}`))] : [];
  });
}

const spotOf = (card: Card, view: View, shown: unknown, v: number, mine: Answered | undefined): ReadSpot =>
  ({ card: card.id, kind: card.kind, question: view.question ?? "", ...(view.context ? { context: view.context } : {}), spot: shown, v, ...(mine ? { mine } : {}) });

/**
 * A chapter's text and the words in it still open, in verse order. A word the rule has settled, or sent to Raymond,
 * reads as plain text; one this person answered stays marked, with their answer, while it is still open. Words on a
 * check someone else is holding are shown too: anyone reading past a word may answer it.
 */
export async function readChapter(db: Db, email: string, book: string, ch: number): Promise<{ verses: Verses | null; spots: ReadSpot[] }> {
  const row = await db.prepare("SELECT verses FROM chapters WHERE book = ? AND ch = ?").bind(book, ch).first<{ verses: string }>();
  const cards = (await db.prepare(`SELECT c.* FROM cards c WHERE c.book = ? AND c.practice = 0 AND c.status = 'open'
      AND EXISTS (SELECT 1 FROM json_each(c.body, '$.spots') s WHERE s.value ->> 'key' LIKE ?) ORDER BY c.seq`).bind(book, `${book}.${ch}.%`).all<CardRow>()).results;
  const ids = JSON.stringify(cards.map((c) => c.id));
  const mine = new Map((await db.prepare("SELECT card_id, spot, value, reason FROM answers WHERE email = ? AND card_id IN (SELECT value FROM json_each(?))")
    .bind(email, ids).all<{ card_id: string; spot: string; value: string; reason: string | null }>()).results
    .map((a) => [`${a.card_id} ${a.spot}`, { value: JSON.parse(a.value) as Value, ...(a.reason ? { reason: a.reason } : {}) }]));
  const spots: ReadSpot[] = [];
  for (const r of cards) spots.push(...openIn(parse(r), await votes(db, r.id), mine, book, ch));
  spots.sort((a, b) => a.v - b.v);
  return { verses: row ? (JSON.parse(row.verses) as Verses) : null, spots };
}

/**
 * Every book with text on the site: how many chapters it has, and in each chapter the words still open that this
 * person hasn't answered. A word already settled on a check that is still open doesn't count.
 */
export async function readBooks(db: Db, email: string): Promise<Record<string, { chapters: number; open: Record<number, number> }>> {
  const out: Record<string, { chapters: number; open: Record<number, number> }> = {};
  for (const r of (await db.prepare("SELECT book, MAX(ch) AS n FROM chapters GROUP BY book").all<{ book: string; n: number }>()).results) out[r.book] = { chapters: r.n, open: {} };
  const rows = (await db.prepare(`SELECT c.id, c.outcome, s.value ->> 'key' AS key FROM cards c, json_each(c.body, '$.spots') s
    WHERE c.practice = 0 AND c.status = 'open'
      AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.card_id = c.id AND a.spot = s.value ->> 'key' AND a.email = ?)`).bind(email)
    .all<{ id: string; outcome: string | null; key: string }>()).results;
  const outcomes = new Map<string, Record<string, Outcome>>();
  for (const r of rows) {
    if (!outcomes.has(r.id)) outcomes.set(r.id, JSON.parse(r.outcome ?? "{}") as Record<string, Outcome>);
    const at = placeOf(r.key), b = out[at.book];
    if (!b || (outcomes.get(r.id)![r.key]?.status ?? "open") !== "open") continue;
    b.open[at.ch] = (b.open[at.ch] ?? 0) + 1;
  }
  return out;
}
