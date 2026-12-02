import { expect, test } from "bun:test";
import { answerFits, confidenceOf, driftItem, glossaryItems, glossaryJudgePath, glossarySig, heldItems, sigOf, pileOf, promptFor, readAnswer, withGlossaryAnswers, wordItems, type DriftItem, type HeldItem, type WordItem } from "./answering.js";

const source = new Map([["GEN.30.43", { text: "and camels, and asses." }], ["GEN.44.13", { text: "and laded every man his ass" }]]);
const none = { dictionary: [], original: [] };

const word: WordItem = wordItems([{
  id: "Q-ass", status: "open", forms: ["asses", "ass"],
  verses: [
    { verse: "GEN.30.43", ref: "Genesis 30:43", kjv: "asses", question: "donkeys? (also doubted by translator-clarity)", parts: ["and camels, and ", "asses", "."] },
    { verse: "GEN.44.13", ref: "Genesis 44:13", kjv: "ass", question: "donkeys?", parts: ["and loaded every man his ", "ass", ""] },
  ],
}, { id: "Q-x", status: "resolved", forms: [], verses: [] }], source)[0]! as WordItem;

test("an open word becomes one item, its backing kept from the judge", () => {
  expect(word.question).toBe("donkeys?");
  expect(word.verses.map((v) => [v.form, v.text])).toEqual([["asses", "and camels, and asses."], ["ass", "and loaded every man his ass"]]);
  expect(promptFor(word, none)).not.toContain("clarity");
});

test("a word answer keeps or changes each verse; keeping every verse agrees with the translators", () => {
  const r = readAnswer(word, { verses: [{ n: 1, wording: "donkeys" }, { n: 2, wording: "Ass" }] });
  expect(r.answer).toEqual([{ verse_id: "GEN.30.43", kjv: "asses", wording: "donkeys" }, { verse_id: "GEN.44.13", kjv: "ass", wording: null }]);
  expect(r.agrees).toBe(false);
  expect(readAnswer(word, { verses: [] }).agrees).toBe(true);
});

const held: HeldItem = heldItems([{
  batch: "GEN.1.b06", status: "open", question: "fowl or birds?", verses: ["GEN.1.20"],
  questions: [{ verse: "GEN.1.20", ref: "1:20", kjv: "fowl", choices: [
    { wording: null, recommended: true, from: ["cadence"], parts: ["and ", "fowl", " that may fly"] },
    { wording: "birds", recommended: false, from: ["minimalist"], parts: ["and ", "birds", " that may fly"] },
  ] }],
}], new Map([["GEN.1.20", { text: "and fowl that may fly" }]]))[0]!;

test("a held batch hides who proposed each choice and which is recommended", () => {
  const p = promptFor(held, none);
  expect(p).toContain(`1. keep "fowl": and fowl that may fly`);
  expect(p).not.toMatch(/cadence|minimalist|recommended/);
  expect(held.questions[0]!.recommended).toBe(0);
});

test("a held answer picks a choice or writes one; it agrees when it picks the recommended one", () => {
  expect(readAnswer(held, { questions: [{ n: 1, choice: 1 }] })).toEqual({ answer: [{ verse_id: "GEN.1.20", kjv: "fowl", choice: 0, wording: null }], agrees: true });
  expect(readAnswer(held, { questions: [{ n: 1, choice: null, wording: "birds of the air" }] }).answer[0]).toMatchObject({ choice: null, wording: "birds of the air" });
});

test("glossary proposals group by form, with the form's other entries beside them; only approval agrees", () => {
  const [g] = glossaryItems([
    { id: "g-unto-to", kjv_form: "unto", sense: "direction", update: "to", status: "ratified" },
    { id: "g-unto-besides", kjv_form: "Unto", sense: "in addition", update: "besides", status: "proposed", applies_when: "took unto", examples: ["GEN.28.9"] },
    { id: "g-x", kjv_form: "x", sense: "s", update: "y", status: "ratified" },
  ]);
  expect(g).toMatchObject({ id: "G-unto", entries: [{ id: "g-unto-besides" }], existing: [{ id: "g-unto-to" }] });
  expect(readAnswer(g!, { entries: [{ n: 1, verdict: "narrow", applies_when: "with wives" }] })).toEqual({ answer: [{ id: "g-unto-besides", verdict: "narrow", applies_when: "with wives" }], agrees: false });
  expect(readAnswer(g!, { entries: [{ n: 1, verdict: "maybe" }] }).answer[0].verdict).toBe("review");
});

test("a glossary answer stops counting once the form's proposals change, so the judge is asked again", () => {
  const entry = { id: "g-unto-besides", kjv_form: "unto", sense: "in addition", update: "besides", status: "proposed", applies_when: "took unto" };
  const [g] = glossaryItems([entry]);
  const a = { kind: "glossary" as const, item: "G-unto", answer: [], reason: "", rule: null, confidence: 1, agrees: true, sure: true, cost: 0, model: "m", at: "", sig: glossarySig(g!) };
  expect(answerFits(g!, a)).toBe(true);
  expect(sigOf(g!)).toEqual({ sig: a.sig });
  expect(answerFits(g!, { ...a, sig: undefined })).toBe(false);
  const [wider] = glossaryItems([entry, { ...entry, id: "g-unto-for", update: "for" }]);
  expect(answerFits(wider!, a)).toBe(false);
  const [reworded] = glossaryItems([{ ...entry, applies_when: "took unto him" }]);
  expect(answerFits(reworded!, a)).toBe(false);
});

const v = (id: string, update: string | null) => ({ verse_id: id, kjv_text: "said unto them", accepted_text: "", changes: update ? [{ kjv: "unto", update }] : [] });

test("a drift group is sampled by rendering, keeping every patched verse", () => {
  const d: DriftItem = driftItem({ group: { id: "G-unto", kjv_form: "unto", verses_total: 9, verses: [v("A", "to"), v("B", "to"), v("C", "to"), v("D", "for"), v("E", "to")] }, result: { patches: [{ verse_id: "E", changes: [{ kjv: "unto", update: "for" }] }] } }, 2);
  expect(d.verses.map((x) => [x.id, x.changed])).toEqual([["A", "to"], ["B", "to"], ["D", "for"], ["E", "to"]]);
  expect(d.patched).toEqual({ E: "for" });
  // The judge agrees when the verses it would change are the ones the pass patched.
  expect(readAnswer(d, { verdict: "drift", verses: [{ n: 1, wording: "to" }, { n: 2, wording: "to" }, { n: 3, wording: "for" }, { n: 4, wording: "for" }] }).agrees).toBe(true);
  expect(readAnswer(d, { verdict: "right", verses: [{ n: 1, wording: "to" }, { n: 2, wording: "to" }, { n: 3, wording: "for" }, { n: 4, wording: "to" }] }).agrees).toBe(false);
});

test("confidence is clamped, unreadable confidence is unsure, and piles follow sure and agrees", () => {
  expect([confidenceOf({ confidence: 1.4 }), confidenceOf({ confidence: "x" }), confidenceOf({ confidence: "0.85" })]).toEqual([1, 0, 0.85]);
  expect([pileOf({ sure: true, agrees: true }), pileOf({ sure: true, agrees: false }), pileOf({ sure: false, agrees: true })]).toEqual(["confirm", "look", "review"]);
});

test("a shared glossary's answers live beside it, and a run's own answers win over them", () => {
  expect(glossaryJudgePath("runs/main-glossary.json")).toBe("runs/main-glossary.judge.jsonl");
  const a = (kind: any, item: string, reason: string) => ({ kind, item, reason }) as any;
  const out = withGlossaryAnswers([a("glossary", "g1", "own")], [a("glossary", "g1", "shared"), a("word", "w1", "stray"), a("glossary", "g2", "shared")]);
  expect(out.map((x) => `${x.item}:${x.reason}`)).toEqual(["g1:shared", "g2:shared", "g1:own"]);
});
