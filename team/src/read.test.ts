import { beforeEach, expect, test } from "bun:test";
import { testDb } from "./testdb";
import type { Db } from "./store";
import type { Card } from "./types";
import { api, type Env } from "./worker";

const OWNER = "owner@example.com";
let db: Db;
beforeEach(() => { db = testDb(); });

async function call(email: string, method: string, path: string, body?: unknown) {
  const env: Env = { DB: db, OWNER_EMAIL: OWNER, DEV_EMAIL: email, BOOK_ORDER: "RUT" };
  const r = await api(new Request(`http://localhost${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) }), env, Date.parse("2026-12-01T10:00:00Z"));
  return { status: r.status, body: (await r.json()) as any };
}

const spotView = (key: string, kjv: string, before: string, after: string, others: string[]) => ({
  key, ref: key, kjv, parts: [before, kjv, after],
  options: [{ wording: null, label: kjv, parts: [before, kjv, after] }, ...others.map((w) => ({ wording: w, label: w, parts: [before, w, after] }))],
});
const card = (id: string, seq: number, spots: { key: string; judge?: string | null; view: unknown }[], extra: Partial<Card> = {}): Card => ({
  id, book: "RUT", run: "main-RUT", kind: id.startsWith("P:") ? "passage" : "word", seq,
  spots: spots.map(({ key, judge }) => (judge === undefined ? { key } : { key, judge })),
  view: { title: id, question: `About ${id}?`, context: "Why it's asked.", spots: spots.map((s) => s.view) }, ...extra,
});
const tarry = card("P:RUT.1.b01", 1009, [
  { key: "RUT.1.9|rest", judge: null, view: spotView("RUT.1.9|rest", "rest", "that you may find ", " each of you", ["peace"]) },
  { key: "RUT.1.13|tarry", judge: "wait", view: spotView("RUT.1.13|tarry", "tarry", "Would you ", " for them", ["wait"]) },
]);
const kinsman = card("W:Q-kinsman", 2001, [
  { key: "RUT.2.1|kinsman", view: spotView("RUT.2.1|kinsman", "kinsman", "Naomi had a ", " of her husband's", ["relative"]) },
  { key: "RUT.1.2|kinsman", view: spotView("RUT.1.2|kinsman", "kinsman", "a ", " there", ["relative"]) },
]);
const TEXT = [
  { ch: 1, verses: [[1, "In the days when the judges ruled."], [2, "a kinsman there"], [9, "that you may find rest each of you"], [13, "Would you tarry for them"]] },
  { ch: 2, verses: [[1, "Naomi had a kinsman of her husband's"]] },
];

async function setUp() {
  for (const [name, email] of [["Grace", "grace@example.com"], ["Tom", "tom@example.com"]]) await call(OWNER, "POST", "/api/helpers", { name, email });
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "RUT", cards: [tarry, kinsman] })).status).toBe(200);
  expect((await call(OWNER, "POST", "/api/sync/text", { book: "RUT", chapters: TEXT })).body).toEqual({ chapters: 2 });
}

test("a chapter comes with its text and the words open in it, in verse order, without the judge's answer", async () => {
  await setUp();
  const r = (await call("grace@example.com", "GET", "/api/read?book=RUT&ch=1")).body;
  expect(r.verses).toEqual(TEXT[0]!.verses);
  expect(r.spots.map((s: any) => [s.v, s.card, s.spot.key])).toEqual([[2, "W:Q-kinsman", "RUT.1.2|kinsman"], [9, "P:RUT.1.b01", "RUT.1.9|rest"], [13, "P:RUT.1.b01", "RUT.1.13|tarry"]]);
  expect(r.spots[1]).toMatchObject({ kind: "passage", question: "About P:RUT.1.b01?", context: "Why it's asked." });
  expect(JSON.stringify(r)).not.toContain(`"judge"`);
});

test("a chapter with no text yet says so, and a bad address is refused", async () => {
  await setUp();
  expect((await call("grace@example.com", "GET", "/api/read?book=RUT&ch=4")).body).toEqual({ verses: null, spots: [] });
  expect((await call("grace@example.com", "GET", "/api/read?book=RUT&ch=0")).status).toBe(400);
  expect((await call("grace@example.com", "GET", "/api/read?book=ruth&ch=1")).status).toBe(400);
});

test("one word answered at a time: it stays marked with the answer until settled, then reads as plain text", async () => {
  await setUp();
  const say = (who: string, key: string, w: string) => call(who, "POST", "/api/answer", { card: "P:RUT.1.b01", answers: [{ key, value: { w }, reason: "plainer" }] });
  expect((await say("grace@example.com", "RUT.1.13|tarry", "tarry")).body.status).toBe("open");
  let r = (await call("grace@example.com", "GET", "/api/read?book=RUT&ch=1")).body;
  expect(r.spots.find((s: any) => s.spot.key === "RUT.1.13|tarry").mine).toEqual({ value: { w: null }, reason: "plainer" });
  // Tom agrees with the judge on "rest": that word is settled though the passage is still open.
  expect((await say("tom@example.com", "RUT.1.9|rest", "rest")).body.status).toBe("open");
  r = (await call("grace@example.com", "GET", "/api/read?book=RUT&ch=1")).body;
  expect(r.spots.map((s: any) => s.spot.key)).toEqual(["RUT.1.2|kinsman", "RUT.1.13|tarry"]);
  const books = (await call("grace@example.com", "GET", "/api/read/books")).body.books;
  expect(books).toEqual({ RUT: { chapters: 2, open: { 1: 1, 2: 1 } } });
  expect((await call("tom@example.com", "GET", "/api/read/books")).body.books.RUT.open).toEqual({ 1: 2, 2: 1 });
});

test("anyone reading may answer a word on a check someone else was handed", async () => {
  await setUp();
  expect((await call("tom@example.com", "GET", "/api/next")).body.card.id).toBe("P:RUT.1.b01");
  expect((await call("grace@example.com", "POST", "/api/answer", { card: "P:RUT.1.b01", answers: [{ key: "RUT.1.13|tarry", value: { w: "wait" } }] })).body.status).toBe("open");
  expect((await call("tom@example.com", "POST", "/api/answer", { card: "P:RUT.1.b01", answers: [{ key: "RUT.1.9|rest", value: { w: "rest" } }] })).body.status).toBe("decided");
});

test("only the Mac or Raymond uploads text, and it must be chapters of verses", async () => {
  await setUp();
  expect((await call("grace@example.com", "POST", "/api/sync/text", { book: "RUT", chapters: TEXT })).status).toBe(404);
  expect((await call(OWNER, "POST", "/api/sync/text", { book: "RUT", chapters: [{ ch: 1, verses: [["1", "x"]] }] })).status).toBe(400);
  expect((await call(OWNER, "POST", "/api/sync/text", { book: "RUT", chapters: [{ ch: 1, verses: [[1, "Only this now."]] }] })).body).toEqual({ chapters: 1 });
  expect((await call("grace@example.com", "GET", "/api/read/books")).body.books.RUT.chapters).toBe(1);
});
