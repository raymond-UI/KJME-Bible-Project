import { beforeEach, expect, test } from "bun:test";
import { testDb } from "./testdb";
import type { Db } from "./store";
import { mail } from "./alert";
import type { Card } from "./types";
import { api, type Env } from "./worker";

const OWNER = "owner@example.com";
let db: Db, now: number;
beforeEach(() => { db = testDb(); now = Date.parse("2026-12-01T10:00:00Z"); inbox.length = 0; });

// Alerts to Raymond, caught here instead of sent.
const inbox: { to: string; raw: string }[] = [];
mail.make = async (_from, to, raw) => ({ to, raw });
const alerts: Partial<Env> = { ALERT: { send: async (m) => { inbox.push(m as { to: string; raw: string }); } }, ALERT_TO: "raymond@example.com" };
const subject = (raw: string) => atob(raw.match(/Subject: =\?UTF-8\?B\?(.*)\?=/)![1]);

async function call(email: string, method: string, path: string, body?: unknown, extra: Partial<Env> = {}) {
  const env: Env = { DB: db, OWNER_EMAIL: OWNER, DEV_EMAIL: email, BOOK_ORDER: "JER", ...extra };
  const r = await api(new Request(`http://localhost${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) }), env, now);
  return { status: r.status, body: (await r.json()) as any };
}

const card = (id: string, seq: number, spots: Card["spots"], extra: Partial<Card> = {}): Card =>
  ({ id, book: "JER", run: "main-JER", kind: "word", seq, spots, view: { text: id }, ...extra });
const wax = card("W:Q-wax-feeble", 2, [{ key: "JER.6.24|wax feeble", judge: "grow feeble" }]);
const passage = card("P:JER.33.b02", 3, [{ key: "JER.33.13|vale", judge: "Valley" }, { key: "JER.33.13|telleth", judge: "counts" }], { kind: "passage" });
const say = (key: string, w: string | null) => ({ key, value: { w } });

async function setUp(cards: Card[] = [wax, passage]) {
  await call(OWNER, "POST", "/api/helpers", { name: "Grace Obi", email: "Grace@Example.com" });
  await call(OWNER, "POST", "/api/helpers", { name: "Tom", email: "tom@example.com" });
  await call(OWNER, "POST", "/api/helpers", { name: "Ada", email: "ada@example.com" });
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards })).status).toBe(200);
}

test("only helpers and the owner get in", async () => {
  await setUp();
  expect((await call("stranger@example.com", "GET", "/api/me")).status).toBe(403);
  expect((await call("grace@example.com", "GET", "/api/me")).body.name).toBe("Grace");
  await call(OWNER, "DELETE", "/api/helpers?email=grace@example.com");
  expect((await call("grace@example.com", "GET", "/api/me")).status).toBe(403);
});

test("helpers can't manage the team or sync", async () => {
  await setUp();
  for (const [m, p] of [["GET", "/api/team"], ["POST", "/api/helpers"], ["GET", "/api/sync/decided"], ["GET", "/api/hard"], ["GET", "/api/applicants"]] as const) {
    expect((await call("grace@example.com", m, p, {})).status).toBe(404);
  }
});

test("off localhost, the dev email lets nobody in", async () => {
  const env: Env = { DB: db, DEV_EMAIL: OWNER, OWNER_EMAIL: OWNER };
  expect((await api(new Request("https://review.example.org/api/me"), env, now)).status).toBe(403);
});

test("a helper never sees the judge's answer", async () => {
  await setUp();
  const r = await call("grace@example.com", "GET", "/api/next");
  expect(r.body.card.id).toBe("W:Q-wax-feeble");
  expect(JSON.stringify(r.body)).not.toContain("grow feeble");
});

test("checks come in reading order, and one handed out isn't handed to someone else", async () => {
  await setUp();
  expect((await call("grace@example.com", "GET", "/api/next")).body.card.id).toBe("W:Q-wax-feeble");
  expect((await call("grace@example.com", "GET", "/api/next")).body.card.id).toBe("W:Q-wax-feeble");
  expect((await call("tom@example.com", "GET", "/api/next")).body.card.id).toBe("P:JER.33.b02");
  now += 25 * 3600_000; // a day later Grace's card goes back to the pool
  expect((await call("ada@example.com", "GET", "/api/next")).body.card.id).toBe("W:Q-wax-feeble");
});

test("one helper agreeing with the judge decides a card, and the Mac pulls it with their name", async () => {
  await setUp();
  const r = await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "Grow feeble")] });
  expect(r.body.status).toBe("decided");
  const pulled = (await call(OWNER, "GET", "/api/sync/decided")).body.cards;
  expect(pulled).toEqual([{ id: wax.id, book: "JER", run: "main-JER", kind: "word", spots: [{ key: "JER.6.24|wax feeble", wording: "grow feeble", by: ["Grace"] }] }]);
  await call(OWNER, "POST", "/api/sync/applied", { ids: [wax.id] });
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards).toEqual([]);
});

test("a passage is decided spot by spot, and waits for its last spot", async () => {
  await setUp();
  const ans = [say("JER.33.13|vale", null), say("JER.33.13|telleth", "counts")];
  expect((await call("grace@example.com", "POST", "/api/answer", { card: passage.id, answers: ans })).body.status).toBe("open");
  // Grace has answered it, so she isn't given it again; Tom is.
  expect((await call("grace@example.com", "GET", "/api/next")).body.card.id).toBe("W:Q-wax-feeble");
  expect((await call("tom@example.com", "GET", "/api/next")).body.card.id).toBe(passage.id);
  expect((await call("tom@example.com", "POST", "/api/answer", { card: passage.id, answers: [say("JER.33.13|vale", "vale"), say("JER.33.13|telleth", "counts")] })).body.status).toBe("decided");
  const [d] = (await call(OWNER, "GET", "/api/sync/decided")).body.cards;
  expect(d.spots).toEqual([{ key: "JER.33.13|vale", wording: null, by: ["Grace", "Tom"] }, { key: "JER.33.13|telleth", wording: "counts", by: ["Grace"] }]);
});

test("three real answers still split go to Raymond's hard cards, and his ruling decides it", async () => {
  await setUp([wax]);
  await call(OWNER, "POST", "/api/helpers", { name: "Ben", email: "ben@example.com" });
  const k = "JER.6.24|wax feeble";
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say(k, null)] });
  await call("tom@example.com", "POST", "/api/answer", { card: wax.id, answers: [{ key: k, value: { unsure: true }, reason: "Not sure what wax means" }] });
  // "Not sure" doesn't count toward the three.
  expect((await call("ada@example.com", "POST", "/api/answer", { card: wax.id, answers: [say(k, "become weak")] })).body.status).toBe("open");
  expect((await call("ben@example.com", "POST", "/api/answer", { card: wax.id, answers: [say(k, "waste away")] })).body.status).toBe("hard");
  const hard = (await call(OWNER, "GET", "/api/hard")).body.cards;
  expect(hard[0].card.spots[0].judge).toBe("grow feeble");
  expect(hard[0].answers.map((a: any) => a.name)).toEqual(["Grace", "Tom", "Ada", "Ben"]);
  expect(hard[0].answers[1].reason).toBe("Not sure what wax means");
  expect(hard[0].unsaved).toBe(false);
  await call(OWNER, "POST", "/api/rule", { card: wax.id, answers: [{ key: k, w: "grow feeble" }] });
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards[0].spots[0]).toEqual({ key: k, wording: "grow feeble", by: ["Raymond"] });
});

test("a decided card the Mac can't save goes to Raymond's hard cards", async () => {
  await setUp([wax]);
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "grow feeble")] });
  await call(OWNER, "POST", "/api/sync/failed", { ids: [wax.id] });
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards).toEqual([]);
  const hard = (await call(OWNER, "GET", "/api/hard")).body.cards;
  expect(hard.map((c: any) => [c.card.id, c.unsaved])).toEqual([[wax.id, true]]);
  // Once Raymond rules it in the viewer, the Mac's next upload leaves it out and it closes.
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [] })).body.closed).toBe(1);
  expect((await call(OWNER, "GET", "/api/hard")).body.cards).toEqual([]);
});

test("answers that don't fit the card are refused", async () => {
  await setUp();
  for (const answers of [[], [{ key: "JER.6.24|wax feeble", value: { w: "  " } }], [{ key: "JER.6.24|wax feeble", value: {} }], [say("JER.6.24|wax feeble", "x".repeat(201))]]) {
    expect((await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers })).status).toBe(400);
  }
});

test("answers to a spot the card no longer has say the check changed, so the page loads it again", async () => {
  await setUp();
  const r = await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.1.1|nope", null)] });
  expect([r.status, r.body.stale]).toEqual([409, true]);
});

test("an error that isn't the sender's shows a plain message, not the database's", async () => {
  const broken = { prepare: () => { throw new Error("D1_ERROR: too many rows read"); }, batch: async () => [] } as unknown as Db;
  const r = await api(new Request("http://localhost/api/next"), { DB: broken, OWNER_EMAIL: OWNER, DEV_EMAIL: OWNER }, now);
  expect(r.status).toBe(503);
  expect(JSON.stringify(await r.json())).not.toContain("D1_ERROR");
});

test("practice comes first, and shows Raymond's ruling after answering", async () => {
  const p = (n: number) => card(`W:practice-${n}`, n, [{ key: `JER.1.${n}|x`, ruled: n % 2 ? null : "y" }], { practice: true, note: `why ${n}` });
  await setUp([wax, p(1), p(2)]);
  const first = await call("grace@example.com", "GET", "/api/next");
  expect(first.body.card.id).toBe("W:practice-1");
  expect(JSON.stringify(first.body.card)).not.toContain("why 1");
  expect(first.body.practice).toEqual({ done: 0, total: 2 });
  const r = await call("grace@example.com", "POST", "/api/answer", { card: "W:practice-1", answers: [say("JER.1.1|x", null)] }, alerts);
  expect(r.body).toEqual({ status: "practice", ruled: [{ key: "JER.1.1|x", ruled: null }], note: "why 1" });
  await call("grace@example.com", "GET", "/api/next");
  await call("grace@example.com", "POST", "/api/answer", { card: "W:practice-2", answers: [say("JER.1.2|x", null)] }, alerts);
  // Raymond hears once, even if she answers the last one again.
  await call("grace@example.com", "POST", "/api/answer", { card: "W:practice-2", answers: [say("JER.1.2|x", "z")] }, alerts);
  expect(inbox.map((m) => [m.to, subject(m.raw)])).toEqual([["raymond@example.com", "Grace is waiting for you"]]);
  // One of two matched Raymond, under the bar: Grace waits until he lets her in.
  expect((await call("grace@example.com", "GET", "/api/next")).body).toEqual({ card: null, held: true });
  const me = (await call("grace@example.com", "GET", "/api/me")).body;
  expect([me.practice, me.held]).toEqual([{ done: 2, total: 2, score: 1 }, true]);
  expect((await call(OWNER, "GET", "/api/team")).body.helpers.find((h: any) => h.name === "Grace").held).toBe(true);
  await call(OWNER, "POST", "/api/helpers/clear", { email: "grace@example.com" });
  expect((await call("grace@example.com", "GET", "/api/next")).body.card.id).toBe(wax.id);
  expect((await call("grace@example.com", "GET", "/api/me")).body.held).toBe(false);
  // Practice answers never decide anything.
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards).toEqual([]);
});

test("the owner has no practice, and a helper's practice ends once they answer a real check", async () => {
  const p = (n: number) => card(`W:practice-${n}`, n, [{ key: `JER.1.${n}|x`, ruled: null }], { practice: true });
  await setUp([wax, p(1)]);
  expect((await call(OWNER, "GET", "/api/me")).body.practice).toEqual({ done: 0, total: 0, score: 0 });
  expect((await call(OWNER, "GET", "/api/next")).body.card.id).toBe(wax.id);
  // A practice card the owner held from before isn't handed back.
  await db.prepare("INSERT INTO leases (card_id, email, until) VALUES ('W:practice-1', ?, '2027-01-01')").bind(OWNER).run();
  expect((await call(OWNER, "GET", "/api/next")).body.card.id).toBe(wax.id);
  await call("grace@example.com", "GET", "/api/next");
  await call("grace@example.com", "POST", "/api/answer", { card: "W:practice-1", answers: [say("JER.1.1|x", null)] });
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", null)] });
  // More practice arrives later: Grace is past practice already, so it doesn't come back.
  await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [wax, passage, p(1), p(2), p(3)] });
  expect((await call("grace@example.com", "GET", "/api/me")).body.practice).toEqual({ done: 1, total: 1, score: 1 });
  expect((await call("grace@example.com", "GET", "/api/next")).body.card.id).toBe(passage.id);
});

test("a person can check one book; it frees what they held elsewhere, and home learns where they were", async () => {
  const gen = card("W:Q-gen", 1, [{ key: "GEN.1.1|x", judge: null }], { book: "GEN", run: "main-GEN" });
  await setUp();
  await call(OWNER, "POST", "/api/sync/cards", { book: "GEN", cards: [gen] });
  const all = { BOOK_ORDER: "" };
  // Without a book, Bible order: Genesis first. Grace holds it.
  expect((await call("grace@example.com", "GET", "/api/next", undefined, all)).body.card.id).toBe(gen.id);
  expect((await call("tom@example.com", "GET", "/api/next?book=gen", undefined, all)).body).toEqual({ card: null });
  // Grace goes to Jeremiah, so Genesis is free for Tom.
  expect((await call("grace@example.com", "GET", "/api/next?book=JER", undefined, all)).body.card.id).toBe(wax.id);
  expect((await call("tom@example.com", "GET", "/api/next?book=GEN", undefined, all)).body.card.id).toBe(gen.id);
  expect((await call("ada@example.com", "GET", "/api/next?book=XYZ", undefined, all)).body).toEqual({ card: null });
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", null)] });
  expect((await call("grace@example.com", "GET", "/api/me", undefined, all)).body.book).toBe("JER");
  expect((await call("tom@example.com", "GET", "/api/me", undefined, all)).body.book).toBeUndefined();
  // Grace answered in Jeremiah; Tom holds a Genesis card.
  expect((await call("ada@example.com", "GET", "/api/progress", undefined, all)).body.active).toEqual({ JER: 1, GEN: 1 });
});

test("re-uploading closes cards ruled on the Mac and keeps decisions", async () => {
  await setUp();
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "grow feeble")] });
  const r = await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [] });
  expect(r.body).toEqual({ added: 0, updated: 0, closed: 1 });
  expect((await call("tom@example.com", "GET", "/api/next")).body).toEqual({ card: null });
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards.map((c: any) => c.id)).toEqual([wax.id]);
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [{ ...passage, book: "ISA" }] })).status).toBe(400);
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [{ ...passage, spots: [] }] })).status).toBe(400);
});

test("re-uploading the same cards writes nothing, and a card can't move to another book", async () => {
  await setUp();
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [wax, passage] })).body).toEqual({ added: 0, updated: 0, closed: 0 });
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [{ ...wax, seq: 9 }, passage] })).body).toEqual({ added: 0, updated: 1, closed: 0 });
  expect((await call(OWNER, "POST", "/api/sync/cards", { book: "ISA", cards: [{ ...wax, book: "ISA" }] })).status).toBe(400);
});

test("a typed wording matching a listed one is saved as listed", async () => {
  const opts = { spots: [{ key: "JER.6.24|wax feeble", options: [{ wording: null }, { wording: "grow feeble" }] }] };
  await setUp([{ ...wax, spots: [{ key: "JER.6.24|wax feeble" }], view: opts }]);
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "Grow feeble.")] });
  await call("tom@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "GROW feeble")] });
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards[0].spots[0].wording).toBe("grow feeble");
});

test("once decided, a helper's answer can't be changed, but a second look can be added", async () => {
  await setUp([wax]);
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "grow feeble")] });
  const again = await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [{ key: "JER.6.24|wax feeble", value: { unsure: true } }] });
  expect(again.body.status).toBe("decided");
  expect((await call("tom@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", null)] })).body.status).toBe("decided");
  const t = (await call(OWNER, "GET", "/api/team")).body.helpers;
  expect(t.map((h: any) => [h.name, h.agreement])).toEqual([["Grace", { same: 1, of: 1 }], ["Tom", { same: 0, of: 1 }], ["Ada", { same: 0, of: 0 }]]);
});

test("asking again for a card doesn't extend its hold", async () => {
  await setUp([wax]);
  expect((await call("grace@example.com", "GET", "/api/next")).body.card.id).toBe(wax.id);
  now += 20 * 3600_000;
  expect((await call("grace@example.com", "GET", "/api/next")).body.card.id).toBe(wax.id);
  now += 5 * 3600_000;
  // A day after it was first handed out, it's free for someone else.
  expect((await call("tom@example.com", "GET", "/api/next")).body.card.id).toBe(wax.id);
});

test("a new judge answer in an upload can decide a card helpers already answered", async () => {
  await setUp([{ ...wax, spots: [{ key: "JER.6.24|wax feeble" }] }]);
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "grow feeble")] });
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards).toEqual([]);
  await call(OWNER, "POST", "/api/sync/cards", { book: "JER", cards: [wax] });
  expect((await call(OWNER, "GET", "/api/sync/decided")).body.cards.map((c: any) => c.id)).toEqual([wax.id]);
});

test("the team page shows each helper's counts and agreement", async () => {
  await setUp();
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say("JER.6.24|wax feeble", "grow feeble")] });
  await call("tom@example.com", "POST", "/api/answer", { card: passage.id, answers: [say("JER.33.13|vale", "Valley"), say("JER.33.13|telleth", "counts")] });
  const helpers = (await call(OWNER, "GET", "/api/team")).body.helpers;
  expect(helpers.map((h: any) => [h.name, h.total, h.agreement.same, h.agreement.of])).toEqual([["Grace", 1, 1, 1], ["Tom", 1, 2, 2], ["Ada", 0, 0, 0]]);
  expect((await call("ada@example.com", "GET", "/api/progress")).body.books).toEqual({ JER: { decided: 2 } });
});

test("a request from another site can't change anything", async () => {
  await setUp();
  const env: Env = { DB: db, OWNER_EMAIL: OWNER, DEV_EMAIL: OWNER };
  const r = await api(new Request("http://localhost/api/helpers", { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" }), env, now);
  expect(r.status).toBe(403);
});

test("a helper who matches Raymond on enough practice goes straight on", async () => {
  const p = (n: number) => card(`W:practice-${n}`, n, [{ key: `JER.1.${n}|x`, ruled: null }], { practice: true });
  await setUp([wax, p(1), p(2)]);
  for (const n of [1, 2]) {
    await call("tom@example.com", "GET", "/api/next");
    await call("tom@example.com", "POST", "/api/answer", { card: `W:practice-${n}`, answers: [say(`JER.1.${n}|x`, null)] }, alerts);
  }
  expect(inbox).toEqual([]);
  expect((await call("tom@example.com", "GET", "/api/next")).body.card.id).toBe(wax.id);
});

test("a removed helper's answers stop counting on cards still open", async () => {
  await setUp([wax]);
  const k = "JER.6.24|wax feeble";
  await call("grace@example.com", "POST", "/api/answer", { card: wax.id, answers: [say(k, "become weak")] });
  await call(OWNER, "DELETE", "/api/helpers?email=grace@example.com");
  // Tom agrees with Grace's answer; with hers gone, nothing is decided.
  expect((await call("tom@example.com", "POST", "/api/answer", { card: wax.id, answers: [say(k, "become weak")] })).body.status).toBe("open");
});

test("two helpers never go by the same name", async () => {
  await setUp();
  expect((await call(OWNER, "POST", "/api/helpers", { name: "Grace Adeyemi", email: "grace.a@example.com" })).body.name).toBe("Grace A.");
  expect((await call(OWNER, "POST", "/api/helpers", { name: "Tom", email: "tom2@example.com" })).status).toBe(400);
  expect((await call(OWNER, "POST", "/api/helpers", { name: "Raymond Eze", email: "r@example.com" })).body.name).toBe("Raymond E.");
  // Adding someone again keeps their own name.
  expect((await call(OWNER, "POST", "/api/helpers", { name: "Tom", email: "tom@example.com" })).body.name).toBe("Tom");
});

test("today starts at the person's own midnight", async () => {
  const { dayStart } = await import("./store");
  const t = Date.parse("2026-12-02T23:30:00Z");
  expect(dayStart(t)).toBe("2026-12-02T00:00:00.000Z");
  expect(dayStart(t, -60)).toBe("2026-12-02T23:00:00.000Z");
  expect(dayStart(t, 300)).toBe("2026-12-02T05:00:00.000Z");
  expect(dayStart(t, 99999)).toBe("2026-12-02T00:00:00.000Z");
});
