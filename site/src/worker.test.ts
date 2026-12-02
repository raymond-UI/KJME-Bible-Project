import { expect, test } from "bun:test";
import { applicants } from "../../team/src/apply";
import { testDb } from "../../team/src/testdb";
import { mail } from "../../team/src/alert";
import { join } from "./worker";

const inbox: string[] = [];
mail.make = async (_from, _to, raw) => raw;
const alerts = { ALERT: { send: async (m: unknown) => { inbox.push(m as string); } }, ALERT_TO: "raymond@example.com" };

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://kjmebible.com/api/join", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const grace = { name: "Grace Obi", email: "grace@example.com", profile: "https://www.linkedin.com/in/grace" };

test("a request is saved for Raymond", async () => {
  const DB = testDb();
  const r = await join(post(grace, { origin: "https://kjmebible.com", "cf-connecting-ip": "1.2.3.4" }), { DB });
  expect(r.status).toBe(200);
  expect((await applicants(DB)).map((a) => a.email)).toEqual(["grace@example.com"]);
});

test("bad requests say what to fix; scripts and other sites get nothing saved", async () => {
  const DB = testDb();
  expect((await (await join(post({ ...grace, profile: "" }), { DB })).json() as { error: string }).error).toContain("profile");
  expect((await join(post({ ...grace, website: "spam.example" }), { DB })).status).toBe(200);
  expect((await join(post(grace, { origin: "https://evil.example" }), { DB })).status).toBe(403);
  expect(await applicants(DB)).toEqual([]);
});

test("Raymond hears about a new request once, not about repeats or people let go recently", async () => {
  const DB = testDb(), env = { DB, ...alerts };
  inbox.length = 0;
  await join(post(grace), env);
  await join(post({ ...grace, name: "Grace O." }), env);
  expect(inbox.length).toBe(1);
  expect(atob(inbox[0].match(/Subject: =\?UTF-8\?B\?(.*)\?=/)![1])).toBe("Grace Obi asked to join the review team");
  await DB.prepare("UPDATE applicants SET status = 'dismissed', settled_at = ?").bind(new Date().toISOString()).run();
  await join(post(grace), env);
  expect(inbox.length).toBe(1);
});
