import { expect, test } from "bun:test";
import { extractJson, limiter } from "./util.js";

test("a limiter runs at most n at once and runs every one", async () => {
  const run = limiter(2);
  let active = 0, peak = 0;
  const job = (i: number) => run(async () => {
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return i;
  });
  expect(await Promise.all([1, 2, 3, 4, 5].map(job))).toEqual([1, 2, 3, 4, 5]);
  expect(peak).toBe(2);
});

test("a limiter frees the slot when a job throws", async () => {
  const run = limiter(1);
  await expect(run(async () => { throw new Error("x"); })).rejects.toThrow("x");
  expect(await run(async () => 7)).toBe(7);
});

test("extractJson reads fenced JSON and drops a closing bracket that matches nothing open", () => {
  expect(extractJson('Here:\n```json\n{"a":[1,{"b":"x]}"}]}\n```')).toEqual({ a: [1, { b: "x]}" }] });
  expect(extractJson('{"ranking":["A"],"summary":"A wins."],"next":[]} trailing')).toEqual({ ranking: ["A"], summary: "A wins.", next: [] });
  expect(() => extractJson('{"a":[1,2')).toThrow("unterminated");
});
