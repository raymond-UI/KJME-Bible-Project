import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Candidate } from "./checks.js";
import { keptDoubts, Questions, triageDoubts, type Evidence } from "./doubts.js";
import { Glossary, type GlossaryEntry } from "./glossary.js";

const dir = () => mkdtempSync(join(tmpdir(), "kjme-q-"));
const entry = (o: Partial<GlossaryEntry>): GlossaryEntry => ({ id: "g-x", kjv_form: "fair", sense: "s", update: "KEEP", category: "shifted_meaning", status: "ratified", ratified_by: "human:Raymond", ...o });
const glossary = (entries: GlossaryEntry[] = []) => { const g = new Glossary(join(dir(), "g.json"), 3, false); g.entries = entries; return g; };
const cand = (author: string, changes: { kjv: string; update: string }[] = [], doubts: Candidate["doubts"] = []) =>
  ({ id: `b.${author}`, author, doubts, verses: [{ id: "GEN.12.14", text: "", changes: changes.map((c) => ({ kjv: { text: c.kjv }, update: { text: c.update } })) }] }) as unknown as Candidate;
const none: Evidence = { others: [], reviewNotes: [] };
const at = { run: "r", batch_id: "GEN.12.b04" };
const fair = { verse_id: "GEN.12.14", kjv: "fair", question: "beautiful?" };

test("only doubts on words the accepted text keeps count, once each", () => {
  const ds = [fair, { verse_id: "GEN.12.14", kjv: "Fair" }, { verse_id: "GEN.12.14", kjv: "fai" }, { kjv: "x" }];
  expect(keptDoubts(ds, [{ id: "GEN.12.14", text: "she was very fair." }])).toEqual([fair]);
  expect(keptDoubts(ds, [{ id: "GEN.12.14", text: "she was very beautiful." }])).toEqual([]);
});

test("a person's KEEP entry settles a doubt; one doubt with nothing behind it is only noted", () => {
  const qs = new Questions(join(dir(), "q.json"));
  expect(triageDoubts([fair], none, glossary([entry({})]), qs, at)[0]!.verdict).toBe("settled");
  expect(triageDoubts([fair], none, glossary(), qs, at)[0]!.verdict).toBe("noted");
  expect(qs.open("fair")?.opened).toBeNull();
});

test("a doubt another translator acted on opens one question; later doubts on the word join it, across runs", () => {
  const path = join(dir(), "q.json");
  const ev: Evidence = { others: [cand("translator-clarity", [{ kjv: "very fair", update: "very beautiful" }])], reviewNotes: [] };
  const first = triageDoubts([fair], ev, glossary(), new Questions(path), at)[0]!;
  expect(first).toMatchObject({ verdict: "opened", backing: ["changed by translator-clarity"], question_id: "Q-fair" });
  const later = triageDoubts([{ verse_id: "SNG.1.15", kjv: "fair" }], none, glossary(), new Questions(path), { run: "r2", batch_id: "SNG.1.b03" })[0]!;
  expect(later).toMatchObject({ verdict: "attached", question_id: "Q-fair" });
  expect(new Questions(path).open("fair")!.verses.map((v) => v.verse_id)).toEqual(["GEN.12.14", "SNG.1.15"]);
});

test("a second translator's doubt, a reviewer's note or a glossary entry that changes the word each back a doubt", () => {
  const backs = (ev: Evidence, g = glossary()) => triageDoubts([fair], ev, g, new Questions(join(dir(), "q.json")), at)[0]!.backing;
  expect(backs({ others: [cand("translator-cadence", [], [{ verse_id: "GEN.12.14", kjv: "Fair" }])], reviewNotes: [] })).toEqual(["also doubted by translator-cadence"]);
  expect(backs({ others: [], reviewNotes: ["G1: \"fair\" may read as light-skinned"] })).toEqual(["a reviewer objected"]);
  expect(backs({ others: [], reviewNotes: ["G1 fail on affair"] })).toEqual([]);
  expect(backs(none, glossary([entry({ id: "g-fair-beautiful", update: "beautiful", status: "proposed", ratified_by: null })]))).toEqual(["glossary g-fair-beautiful changes it"]);
});

test("the third note on the same word opens the question, with the noted verses in it", () => {
  const qs = new Questions(join(dir(), "q.json"));
  const ids = ["GEN.12.11", "GEN.12.14", "GEN.24.16"];
  const verdicts = ids.map((id) => triageDoubts([{ verse_id: id, kjv: "fair" }], none, glossary(), qs, at)[0]!.verdict);
  expect(verdicts).toEqual(["noted", "noted", "opened"]);
  expect(qs.open("fair")!.verses.map((v) => v.verse_id)).toEqual(ids);
});
