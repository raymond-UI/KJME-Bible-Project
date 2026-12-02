import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyRulings, Glossary, reviewArgs, reviewLine, rulingsArg, sharedGlossary, type GlossaryEntry } from "./glossary.js";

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

test("a human's answer rules its verse, not the edition; a model's proposal stays proposed", () => {
  const g = new Glossary(tmp(), 3, false);
  g.propose([prop({ kjv_form: "charity", update: "love", sense: "agape", applies_when: "love as a virtue" })], "D-1");
  const ids = g.rule([{ verse_id: "JUD.1.12", kjv: "charity", wording: "love" }, { verse_id: "JUD.1.6", kjv: "first estate", wording: null }], "Raymond", "D-9");
  expect(g.get("g-charity-love")!.status).toBe("proposed");
  expect(g.get(ids[0]!)).toMatchObject({ kjv_form: "charity", update: "love", status: "ratified", ratified_by: "Raymond", verses: ["JUD.1.12"], examples: ["JUD.1.12"] });
  expect(g.get(ids[1]!)).toMatchObject({ kjv_form: "first estate", update: "KEEP", status: "ratified", verses: ["JUD.1.6"] });
  // A second answer with the same rendering joins the ruling; it still covers only the verses answered.
  expect(g.rule([{ verse_id: "1CO.13.4", kjv: "charity", wording: "love" }], "Raymond", "D-10")).toEqual([ids[0]!]);
  expect(g.get(ids[0]!)!.verses).toEqual(["JUD.1.12", "1CO.13.4"]);
  const at = (id: string) => g.relevant([{ id, text: "charity suffereth long" }]).map((e) => e.id);
  expect(at("1CO.13.4")).toEqual([ids[0]!]);
  expect(at("1CO.8.1")).toEqual([]);
  // Only a person widens it.
  g.review(ids[0]!, "approve", "Raymond", true);
  expect(at("1CO.8.1")).toEqual([ids[0]!]);
});

test("agents see no model entry until a person approves it (audit review point 1)", () => {
  const g = new Glossary(tmp(), 3, false);
  g.propose([prop()], "D-1");
  const id = g.entries[0]!.id;
  const seen = () => g.relevant([{ id: "RUT.1.18", text: "she left speaking unto her" }]).map((e) => e.id);
  expect(seen()).toEqual([]);
  g.review(id, "approve", "Raymond");
  expect(g.get(id)).toMatchObject({ status: "ratified", ratified_by: "Raymond" });
  expect(seen()).toEqual([id]);
  g.review(id, "reject", "Raymond");
  expect(seen()).toEqual([]);
  // A per-run glossary (pilots, bake-offs) still lets model entries in as provisional.
  const run = new Glossary(tmp(), 3);
  run.propose([prop()], "D-1");
  expect(run.relevant([{ id: "RUT.1.18", text: "she left speaking unto her" }])).toHaveLength(1);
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

test("glossary-review needs one verdict and a person's name", () => {
  expect(reviewArgs({ approve: "g-a, g-b", by: "Raymond" })).toEqual({ verdict: "approve", ids: ["g-a", "g-b"], by: "Raymond" });
  expect(reviewArgs({ reject: "g-a", by: "Raymond" }).verdict).toBe("reject");
  expect(() => reviewArgs({ approve: "g-a", reject: "g-b", by: "R" })).toThrow(/not both/);
  expect(() => reviewArgs({ approve: "g-a" })).toThrow(/--by/);
  expect(() => reviewArgs({ approve: true, by: "R" })).toThrow(/--approve/);
});

test("glossary-rule takes each entry once, and a narrowing must say where it applies", () => {
  expect(rulingsArg('[{"id":"g-a","verdict":"approve","applies_when":"x"},{"id":"g-b","verdict":"narrow","applies_when":" with wives "}]'))
    .toEqual([{ id: "g-a", verdict: "approve" }, { id: "g-b", verdict: "narrow", applies_when: "with wives" }]);
  expect(() => rulingsArg([{ id: "g-a", verdict: "narrow" }])).toThrow(/applies_when/);
  expect(() => rulingsArg([{ id: "g-a", verdict: "maybe" }])).toThrow(/verdict/);
  expect(() => rulingsArg([{ id: "g-a", verdict: "reject" }, { id: "g-a", verdict: "approve" }])).toThrow(/twice/);
  expect(() => rulingsArg([])).toThrow(/--rulings/);
});

test("a narrowed approval ratifies the entry only where the person says", () => {
  const g = new Glossary(tmp(), 3, false);
  const e = g.review(g.propose([prop()], "D-1").added[0]!, "approve", "Raymond", false, "speaking to a person");
  expect(e).toMatchObject({ status: "ratified", ratified_by: "Raymond", applies_when: "speaking to a person" });
  expect(e.notes).toContain("narrowed by Raymond");
  // A ruled entry is no longer open, so a second ruling on it changes nothing.
  expect(() => applyRulings(g, [{ id: e.id, verdict: "reject" }], "Raymond")).toThrow(/not open/);
  expect(g.get(e.id)!.status).toBe("ratified");
});

test("glossary-review opens only a shared glossary, and says when a ruling is scoped", () => {
  expect(() => sharedGlossary({})).toThrow(/shared glossary/);
  expect(sharedGlossary({ glossary: { path: "runs/main-glossary.json" } })).toEqual({ path: "runs/main-glossary.json", seed: "data/glossary.seed.json", ratifyAfter: 3 });
  const e = { id: "g-charity-love", kjv_form: "charity", update: "love", status: "ratified", sense: "", category: "" } as GlossaryEntry;
  expect(reviewLine(e)).toBe("g-charity-love: charity -> love ratified");
  expect(reviewLine({ ...e, verses: ["JUD.1.12"] })).toBe("g-charity-love: charity -> love ratified (only JUD.1.12)");
});

test("the step 4 rulings in the seed are well formed and reach translators", () => {
  const seed: GlossaryEntry[] = JSON.parse(readFileSync(join(import.meta.dir, "..", "..", "data", "glossary.seed.json"), "utf8")).entries;
  const ruled = seed.filter((x) => x.ratified_by === "Raymond");
  expect(ruled.length).toBeGreaterThan(80);
  expect(new Set(seed.map((x) => x.id)).size).toBe(seed.length);
  for (const x of ruled) {
    expect(x.status).toBe("ratified");
    expect(x.applies_when?.trim()).toBeTruthy();
    for (const v of x.verses ?? []) expect(x.examples).toContain(v);
  }
  const g = Glossary.open(join(mkdtempSync(join(tmpdir(), "kjme-")), "g.json"), join(import.meta.dir, "..", "..", "data", "glossary.seed.json"), 3, false);
  const ids = (id: string, text: string) => g.relevant([{ id, text }]).map((x) => x.id);
  // Damnation is ruled for four verses only; the model's "cared for" stays rejected and unseen.
  expect(ids("ROM.13.2", "shall receive to themselves damnation")).toContain("g-damnation-judgment");
  expect(ids("MRK.3.29", "is in danger of eternal damnation")).not.toContain("g-damnation-judgment");
  expect(ids("RUT.1.6", "the LORD had visited his people")).toEqual(expect.arrayContaining(["g-visited-keep-rut-1-6"]));
  expect(ids("RUT.1.6", "the LORD had visited his people")).not.toContain("g-visited-cared-for");
});

test("a word ruled edition-wide adopts the model's matching proposal instead of adding a second entry", () => {
  const g = new Glossary(tmp(), 3, false);
  g.propose([prop({ kjv_form: "ass", update: "donkey", sense: "animal", applies_when: "the animal" })], "D-1");
  const [id] = g.rule([{ verse_id: "GEN.44.13", kjv: "ass", wording: "donkey" }], "Raymond", "Q-ass", true);
  expect(id).toBe("g-ass-donkey");
  expect(g.get(id!)).toMatchObject({ status: "ratified", ratified_by: "Raymond" });
  expect(g.get(id!)!.verses).toBeUndefined();
  expect(g.entries.filter((e) => e.kjv_form === "ass")).toHaveLength(1);
});
