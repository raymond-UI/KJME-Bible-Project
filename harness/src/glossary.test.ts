import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Glossary, type GlossaryEntry } from "./glossary.js";

const e = (id: string, update: string): GlossaryEntry => ({ id, kjv_form: "of", sense: id, update, category: "syntax", status: "proposed" });

test("seed entries added later join an existing glossary, and its own rulings win", () => {
  const dir = mkdtempSync(join(tmpdir(), "kjme-"));
  const seed = join(dir, "seed.json"), path = join(dir, "g.json");
  writeFileSync(path, JSON.stringify({ glossary_version: 4, entries: [{ ...e("g-of-keep", "KEEP"), status: "ratified", uses: 9 }] }));
  writeFileSync(seed, JSON.stringify({ entries: [e("g-of-keep", "KEEP"), e("g-of-by", "by")] }));
  const g = Glossary.open(path, seed, 3);
  expect(g.entries.map((x) => [x.id, x.status])).toEqual([["g-of-keep", "ratified"], ["g-of-by", "proposed"]]);
  expect(g.version).toBe(5);
  expect(Glossary.open(path, seed, 3).version).toBe(5);
});
