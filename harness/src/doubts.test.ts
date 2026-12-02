import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Candidate } from "./checks.js";
import { keptDoubts, questionKey, Questions, triageDoubts, type Evidence } from "./doubts.js";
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

test("forms of one word share a question key", () => {
  expect(questionKey("asses")).toBe("ass");
  expect(questionKey("and our asses")).toBe("ass");
  expect(questionKey("A stranger")).toBe("stranger");
  expect(questionKey("his enemies")).toBe("enemy");
  expect(questionKey("after their kinds")).toBe(questionKey("after his kind"));
  expect(questionKey("I have lift up")).toBe("have lift up");
  expect(questionKey("brethren")).toBe("brethren");
  expect(questionKey("this")).toBe("this");
  expect(questionKey("the")).toBe("the");
});

test("a doubt on one form joins the question opened on another", () => {
  const qs = new Questions(join(dir(), "q.json"));
  const ass = { verse_id: "GEN.12.16", kjv: "asses" };
  const opened = triageDoubts([ass], { others: [cand("translator-clarity", [{ kjv: "asses", update: "donkeys" }])].map((c) => ({ ...c, verses: [{ ...c.verses[0]!, id: "GEN.12.16" }] })) as Candidate[], reviewNotes: [] }, glossary(), qs, at)[0]!;
  expect(opened).toMatchObject({ verdict: "opened", question_id: "Q-ass" });
  expect(triageDoubts([{ verse_id: "GEN.22.3", kjv: "his ass" }], none, glossary(), qs, at)[0]).toMatchObject({ verdict: "attached", question_id: "Q-ass" });
});

test("rekey merges questions whose words share a root, and three notes across forms open one", () => {
  const qs = new Questions(join(dir(), "q.json"));
  const v = (id: string, at: string) => ({ run: "r", batch_id: "b", verse_id: id, backing: [], at });
  qs.questions = {
    asses: { id: "Q-asses", key: "asses", status: "open", opened: v("GEN.12.16", "2"), verses: [v("GEN.12.16", "2")], noted: [] },
    ass: { id: "Q-ass", key: "ass", status: "open", opened: null, verses: [], noted: [v("GEN.22.3", "1")] },
    "a stranger": { id: "Q-a-stranger", key: "a stranger", status: "open", opened: null, verses: [], noted: [v("GEN.15.13", "1"), v("GEN.23.4", "3")] },
    stranger: { id: "Q-stranger", key: "stranger", status: "open", opened: null, verses: [], noted: [v("GEN.17.8", "2")] },
  };
  const ids = qs.rekey();
  expect(Object.keys(qs.questions).sort()).toEqual(["ass", "stranger"]);
  expect(qs.questions.ass!.verses.map((x) => x.verse_id)).toEqual(["GEN.22.3", "GEN.12.16"]);
  expect(qs.questions.stranger!.opened?.verse_id).toBe("GEN.23.4");
  expect(qs.questions.stranger!.verses).toHaveLength(3);
  expect(ids.get("Q-asses")).toBe("Q-ass");
  expect(ids.get("Q-a-stranger")).toBe("Q-stranger");
});

test("an answered word's KEEP ruling is edition-wide, closes its question and settles later doubts on any form", () => {
  const qs = new Questions(join(dir(), "q.json")), g = glossary();
  const ass = (verse_id: string, kjv: string) => ({ verse_id, kjv, question: "donkey?" });
  const [t] = triageDoubts([ass("GEN.12.14", "ass")], { others: [cand("translator-clarity", [{ kjv: "ass", update: "donkey" }])], reviewNotes: [] }, g, qs, at);
  g.rule([{ verse_id: "GEN.12.14", kjv: "ass", wording: null }, { verse_id: "GEN.12.14", kjv: "asses", wording: null }], "Raymond", t!.question_id!, true);
  qs.answer(t!.question_id!, [{ verse_id: "GEN.12.14", kjv: "ass", wording: null }], "Raymond");
  expect(qs.open("ass")).toBeUndefined();
  expect(qs.questions["ass"]).toMatchObject({ status: "answered", answer: { by: "Raymond" } });
  expect(g.entries.every((e) => e.verses === undefined)).toBe(true);
  expect(triageDoubts([ass("GEN.24.35", "asses")], none, g, qs, at)[0]!.verdict).toBe("settled");
});
