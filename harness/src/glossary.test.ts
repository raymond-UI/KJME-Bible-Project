import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

const tmp = () => join(mkdtempSync(join(tmpdir(), "kjme-g-")), "g.json");
const prop = (o: Partial<{ kjv_form: string; update: string; sense: string; applies_when: string }> = {}) =>
  ({ kjv_form: "left", sense: "ceased", update: "stopped", category: "archaic_word", applies_when: "left off doing something", example: "GEN.11.8", ...o });

test("a shared glossary ratifies nothing by itself; a model's entry stays proposed", () => {
  const g = new Glossary(tmp(), 2, false);
  g.entries = [{ ...e("g-seed", "by"), created_in: "seed" }];
  const { added } = g.propose([prop()], "D-1");
  for (let i = 0; i < 5; i++) g.recordUses(["g-seed", added[0]!]);
  expect(g.get("g-seed")).toMatchObject({ status: "provisional", uses: 5 });
  expect(g.get(added[0]!)).toMatchObject({ status: "proposed", uses: 5 });
});

test("a per-run glossary still ratifies by use", () => {
  const g = new Glossary(tmp(), 2);
  const { added } = g.propose([prop()], "D-1");
  expect(g.get(added[0]!)!.status).toBe("provisional");
  g.recordUses(added); g.recordUses(added);
  expect(g.get(added[0]!)).toMatchObject({ status: "ratified", ratified_by: "auto" });
});

test("a new entry needs applies_when, and a form with brackets is refused", () => {
  const g = new Glossary(tmp(), 3, false);
  const r = g.propose([prop({ applies_when: "" }), prop({ kjv_form: "left (off)" }), prop({ kjv_form: "wherefore", update: "therefore" })], "D-1");
  expect(r.refused).toEqual(["left -> stopped", "left (off) -> stopped"]);
  expect(r.added).toEqual(["g-wherefore-therefore"]);
  expect(g.get("g-wherefore-therefore")!.applies_when).toBe("left off doing something");
});

test("a conflict holds the entry until a human settles it", () => {
  const g = new Glossary(tmp(), 1);
  g.propose([prop()], "D-1");
  const { conflicts } = g.propose([prop({ update: "ceased" })], "D-2");
  expect(conflicts).toHaveLength(1);
  const id = conflicts[0]!.existing_id;
  g.recordUses([id]); g.recordUses([id]);
  expect(g.get(id)).toMatchObject({ status: "provisional", held: "D-2" });
  const n = g.settle(conflicts[0]!, "proposed", "Raymond");
  expect(g.get(id)!.status).toBe("rejected");
  expect(g.get(n)).toMatchObject({ update: "ceased", status: "ratified", ratified_by: "Raymond", held: null });
  const g2 = new Glossary(tmp(), 1);
  g2.propose([prop()], "D-1");
  const c2 = g2.propose([prop({ update: "ceased" })], "D-2").conflicts[0]!;
  expect(g2.get(g2.settle(c2, "existing", "Raymond"))).toMatchObject({ update: "stopped", status: "ratified", ratified_by: "Raymond" });
});

test("a human's answers become ratified rulings", () => {
  const g = new Glossary(tmp(), 3, false);
  g.propose([prop({ kjv_form: "charity", update: "love", sense: "agape", applies_when: "love as a virtue" })], "D-1");
  const ids = g.rule([{ verse_id: "JUD.1.12", kjv: "charity", wording: "love" }, { verse_id: "JUD.1.6", kjv: "first estate", wording: null }], "Raymond", "D-9");
  expect(g.get(ids[0]!)).toMatchObject({ id: "g-charity-love", status: "ratified", ratified_by: "Raymond", examples: ["GEN.11.8", "JUD.1.12"] });
  expect(g.get(ids[1]!)).toMatchObject({ kjv_form: "first estate", update: "KEEP", status: "ratified", examples: ["JUD.1.6"] });
});

test("a live process's lock blocks another; a dead one's is taken over; writes leave no temp file", () => {
  const p = tmp();
  writeFileSync(p + ".lock", String(process.ppid));
  const g = new Glossary(p, 3);
  expect(() => g.save()).toThrow(/in use by process/);
  writeFileSync(p + ".lock", "999999");
  g.save();
  expect(readFileSync(p + ".lock", "utf8")).toBe(String(process.pid));
  expect(readdirSync(dirname(p)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
});
