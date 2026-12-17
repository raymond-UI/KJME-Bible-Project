import { expect, test } from "bun:test";
import { around, lines } from "./text";

const measure = (t: string) => t.length;
const said = (ls: ReturnType<typeof lines>) => ls.map((l) => l.map((s) => s.t).join(""));

test("a verse that fits is left whole", () => {
  expect(around("And they ", " of the women of Moab", 60)).toEqual(["And they ", " of the women of Moab"]);
});

test("a long verse is cut to whole clauses around the words, and says so", () => {
  const before = "Yet I supposed it necessary to send to you Epaphroditus, my brother, and companion in labour, and fellow soldier, but your messenger, and he that ministered to my ";
  const [b, a] = around(before, ".", 60);
  expect(b).toBe("…\u00a0but your messenger, and he that ministered to my ");
  expect(a).toBe(".");
  const [, end] = around("he ", " went up to the mountain, and sat down there with them, because the day was far spent", 60);
  expect(end).toBe(" went up to the mountain, and sat down there with them\u00a0…");
});

test("lines break at spaces and never overrun", () => {
  const ls = lines([{ t: "and he that ministered to my " }, { t: "wants", as: "old" }, { t: " " }, { t: "needs", as: "new" }, { t: "." }], 14, measure);
  expect(said(ls)).toEqual(["and he that", "ministered to", "my wants", "needs."]);
  for (const l of ls) expect(l.at(-1)!.x + l.at(-1)!.w).toBeLessThanOrEqual(14);
});

test("words in one style join into one stretch; the space between two styles is plain", () => {
  const [l] = lines([{ t: "took them wives", as: "old" }, { t: " " }, { t: "took wives", as: "new" }], 99, measure);
  expect(l!.map((s) => [s.t, s.as])).toEqual([["took them wives", "old"], [" ", undefined], ["took wives", "new"]]);
  expect(l!.map((s) => s.x)).toEqual([0, 15, 16]);
});
