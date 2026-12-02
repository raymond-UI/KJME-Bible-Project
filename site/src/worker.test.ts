import { expect, test } from "bun:test";
import { applicants } from "../../team/src/apply";
import { testDb } from "../../team/src/testdb";
import { join } from "./worker";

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
