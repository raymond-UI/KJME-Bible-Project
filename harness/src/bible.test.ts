import { expect, test } from "bun:test";
import { bibleArgs, bibleBooks } from "./bible.js";

const shared = { glossary: { path: "runs/g.json" }, questions: { path: "runs/q.json" } };

test("bible needs a config with a shared glossary and question list", () => {
  expect(() => bibleArgs({}, () => shared)).toThrow("--config");
  expect(() => bibleArgs({ config: "c.json" }, () => ({ glossary: { path: "g" } }))).toThrow("shared glossary");
});

test("bible's defaults, and books left out in any case", () => {
  const a = bibleArgs({ config: "c.json", skip: "gen, EXO" }, () => shared);
  expect([a.prefix, a.slots, [...a.skip]]).toEqual(["main-", 24, ["GEN", "EXO"]]);
  expect(bibleArgs({ config: "c.json", slots: "8", prefix: "t-" }, () => shared)).toMatchObject({ slots: 8, prefix: "t-" });
});

test("the books in source order, less the ones left out", () => {
  const source = new Map(["GEN.1.1", "GEN.1.2", "EXO.1.1", "LEV.1.1"].map((id) => [id, {} as any]));
  expect(bibleBooks(source, new Set(["EXO"]))).toEqual(["GEN", "LEV"]);
});
