import { beforeEach, expect, test } from "bun:test";
import { accept, applicants, apply, sender, settle, tidy } from "./apply";
import { findHelper, type Db } from "./store";
import { testDb } from "./testdb";

let db: Db;
const now = Date.parse("2026-12-02T10:00:00Z");
beforeEach(() => { db = testDb(); });
const grace = { name: " Grace  Obi ", email: "Grace@Example.com", profile: "linkedin.com/in/grace" };

test("a request is tidied, and a bad one says what to fix", () => {
  expect(tidy(grace)).toEqual({ name: "Grace Obi", email: "grace@example.com", profile: "https://linkedin.com/in/grace" });
  expect(() => tidy({ ...grace, name: "" })).toThrow("Add your name.");
  expect(() => tidy({ ...grace, email: "grace" })).toThrow("doesn't look right");
  expect(() => tidy({ ...grace, profile: "" })).toThrow("profile");
  expect(() => tidy({ ...grace, profile: "javascript:alert(1)" })).toThrow("profile");
});

test("asking again updates the request; a settled one stays settled", async () => {
  await apply(db, tidy(grace), "ip1", now);
  await apply(db, tidy({ ...grace, profile: "https://facebook.com/grace" }), "ip1", now + 1000);
  expect((await applicants(db)).map((a) => a.profile)).toEqual(["https://facebook.com/grace"]);
  await settle(db, "grace@example.com", "dismissed", now);
  await apply(db, tidy(grace), "ip1", now + 2000);
  expect(await applicants(db)).toEqual([]);
  // A month on, someone let go may ask again.
  await apply(db, tidy(grace), "ip2", now + 31 * 86400000);
  expect((await applicants(db)).map((a) => a.email)).toEqual(["grace@example.com"]);
  await accept(db, "grace@example.com", now + 31 * 86400000);
  await apply(db, tidy(grace), "ip3", now + 99 * 86400000);
  expect(await applicants(db)).toEqual([]);
});

test("one address can't flood the list", async () => {
  for (let i = 0; i < 5; i++) await apply(db, tidy({ ...grace, email: `p${i}@example.com` }), "ip1", now + i);
  await expect(apply(db, tidy(grace), "ip1", now + 10)).rejects.toThrow("Try again tomorrow");
  await apply(db, tidy(grace), "ip2", now + 10);
  expect(await sender("1.2.3.4", now)).not.toBe(await sender("1.2.3.4", now + 86400000));
});

test("adding an applicant makes them a helper under their first name", async () => {
  await apply(db, tidy(grace), "ip1", now);
  expect(await accept(db, "grace@example.com", now)).toEqual({ name: "Grace" });
  expect((await findHelper(db, "grace@example.com"))?.name).toBe("Grace");
  expect(await applicants(db)).toEqual([]);
  await expect(accept(db, "grace@example.com", now)).rejects.toThrow("gone");
});
