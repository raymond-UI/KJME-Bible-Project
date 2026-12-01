import { afterEach, beforeEach, expect, test } from "bun:test";
import { applyOps, diffOps, validOps, type Op, type State } from "./sync";
import { pullState, pushState, store, watchSync, type SyncStatus } from "./data";

test("a change to a map is sent a field at a time; anything else whole", () => {
  expect(diffOps("review:r", { a: { s: "ok" }, b: { s: "flag" } }, { a: { s: "ok" }, b: { s: "ok" }, c: { s: "ok" } }))
    .toEqual([{ key: "review:r", field: "b", value: { s: "ok" } }, { key: "review:r", field: "c", value: { s: "ok" } }]);
  expect(diffOps("review:r", { a: 1 }, {})).toEqual([{ key: "review:r", field: "a", del: true }]);
  expect(diffOps("ruleSeeded:r", undefined, true)).toEqual([{ key: "ruleSeeded:r", value: true }]);
  expect(diffOps("calib:r", { n: 1 }, null)).toEqual([{ key: "calib:r", value: null }]);
  expect(diffOps("review:r", { a: 1 }, { a: 1 })).toEqual([]);
});

test("marks made on two devices both stand: each sent only what it changed", () => {
  const phone = diffOps("review:r", { a: { s: "ok" } }, { a: { s: "ok" }, b: { s: "flag" } });
  const mac = diffOps("review:r", { a: { s: "ok" } }, {});
  expect(applyOps({ "review:r": { a: { s: "ok" } } }, [...phone, ...mac])).toEqual({ "review:r": { b: { s: "flag" } } });
});

test("the server takes only the work's keys", () => {
  expect(validOps({ ops: [{ key: "answers:r", field: "b1", value: {} }] })).toBe(true);
  expect(validOps({ ops: [{ key: "view2", value: "clean" }] })).toBe(false);
  expect(validOps({ ops: "x" })).toBe(false);
});

let server: State, posts: Op[][], realFetch: typeof fetch;
beforeEach(() => {
  localStorage.clear(); server = {}; posts = []; realFetch = globalThis.fetch;
  globalThis.fetch = (async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { const ops = JSON.parse(String(init.body)).ops as Op[]; posts.push(ops); server = applyOps(server, ops); return Response.json({ ok: true }); }
    return Response.json(server);
  }) as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

test("opening takes the server's work, sends up work only this browser has, and then sends each mark", async () => {
  server = { "review:r": { a: { s: "ok", note: "" } } };
  localStorage.setItem("kjme:answers:r", JSON.stringify({ b1: { q: { wording: "x" } } }));
  localStorage.setItem("kjme:view2", JSON.stringify("clean"));
  expect(await pullState()).toBe(true);
  expect(store.get("review:r", {})).toEqual({ a: { s: "ok", note: "" } });
  await pushState();
  expect(server["answers:r"]).toEqual({ b1: { q: { wording: "x" } } });
  expect("view2" in server).toBe(false);
  store.set("review:r", { a: { s: "ok", note: "" }, c: { s: "flag", note: "" } });
  await pushState();
  expect(posts.at(-1)).toEqual([{ key: "review:r", field: "c", value: { s: "flag", note: "" } }]);
  expect(store.get("syncq", [1])).toEqual([]);
  expect(await pullState()).toBe(false);
});

test("a change the server didn't take waits and goes with the next", async () => {
  await pullState();
  globalThis.fetch = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
  store.set("review:r", { a: { s: "ok", note: "" } });
  let seen: SyncStatus | null = null;
  const stop = watchSync((st) => { seen = st; });
  expect(await pushState()).toBe(false);
  expect(store.get<Op[]>("syncq", []).length).toBe(1);
  expect(seen!).toEqual({ waiting: 1, failing: true });
  globalThis.fetch = (async (_u: string, init?: RequestInit) => { server = applyOps(server, JSON.parse(String(init!.body)).ops); return Response.json({ ok: true }); }) as unknown as typeof fetch;
  await new Promise((r) => setTimeout(r, 5100));
  expect(seen!).toEqual({ waiting: 0, failing: false });
  expect(server["review:r"]).toEqual({ a: { s: "ok", note: "" } });
  stop();
}, 8000);

test("a browser's first sync keeps its own marks beside the server's; later, the server's copy wins", async () => {
  server = { "review:r": { a: { s: "ok" }, b: { s: "ok" } } };
  localStorage.setItem("kjme:review:r", JSON.stringify({ b: { s: "flag" }, c: { s: "ok" } }));
  await pullState(); await pushState();
  expect(server["review:r"]).toEqual({ a: { s: "ok" }, b: { s: "flag" }, c: { s: "ok" } });
  expect(store.get("review:r", {})).toEqual(server["review:r"]!);
  server = { "review:r": { a: { s: "ok" } } };
  expect(await pullState()).toBe(true);
  expect(store.get("review:r", {})).toEqual({ a: { s: "ok" } });
});
