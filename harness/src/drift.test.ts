import { expect, test } from "bun:test";
import type { CandVerse, Change } from "./checks.js";
import { driftAnswersArg, placeNow, readsAs, reword } from "./drift.js";

const at = (s: string, w: string, from = 0) => { const i = s.indexOf(w, from); return { start: i, end: i + w.length, text: w }; };
const change = (kjvText: string, text: string, k: string, u: string, o: Partial<Change> = {}): Change => ({
  id: "c", verse_id: "V", kjv: at(kjvText, k), update: at(text, u), category: "archaic_word", reason: "r",
  glossary_id: null, uncertain: false, evidence: [], auto: false, ...o,
});
const verse = (text: string, changes: Change[]): CandVerse => ({ id: "V", text, pronoun_marks: [], italics: [], changes });

const K = "And he said unto them, Go from thence.";

test("a form is placed where it sits now: kept, changed, or part of a word-for-word change", () => {
  const t = "And he said to them, Go from there.";
  expect(t.slice(...Object.values(placeNow(K, t, "unto")!) as [number, number])).toBe("to");
  expect(t.slice(...Object.values(placeNow(K, t, "from thence")!) as [number, number])).toBe("from there");
  expect(placeNow(K, K, "unto")).toEqual({ start: K.indexOf("unto"), end: K.indexOf("unto") + 4 });
  expect(placeNow(K, t, "nowhere")).toBeNull();
});

test("rewording a form swaps it in and replaces the change inside it, keeping the others", () => {
  const t = "And he said to them, Go from there.";
  const v = verse(t, [change(K, t, "unto", "to"), change(K, t, "thence", "there")]);
  const r = reword(K, v, "unto", "for", "Raymond");
  expect(typeof r).toBe("object");
  if (typeof r === "string") return;
  expect(r.text).toBe("And he said for them, Go from there.");
  expect(r.changes.map((c) => [c.kjv, c.update, c.reason])).toEqual([["thence", "there", "r"], ["unto", "for", "Made consistent by Raymond."]]);
  // Keeping the KJV word drops the change and puts the word back.
  const kept = reword(K, v, "unto", null, "Raymond");
  expect(typeof kept === "object" && kept.text).toBe("And he said unto them, Go from there.");
  expect(readsAs(K, v, "unto", "to")).toBe(true);
  expect(readsAs(K, v, "unto", null)).toBe(false);
});

test("a form changed as part of a wider change is refused, to be edited by hand", () => {
  const t = "And he told them, Go from there.";
  const v = verse(t, [change(K, t, "said unto", "told")]);
  expect(reword(K, v, "unto", "to", "Raymond")).toMatch(/part of "said unto"; edit it by hand/);
});

test("drift answers name each verse once; a blank wording keeps the KJV word", () => {
  expect(driftAnswersArg('[{"verse_id":"A","wording":" to "},{"verse_id":"B","wording":""}]')).toEqual([{ verse_id: "A", wording: "to" }, { verse_id: "B", wording: null }]);
  expect(() => driftAnswersArg("[]")).toThrow();
  expect(() => driftAnswersArg([{ verse_id: "A", wording: "x" }, { verse_id: "A", wording: null }])).toThrow(/twice/);
});

test("a form whose change merged with its neighbour's is found by its own change, and can be reworded", () => {
  const k = "wherefore standest thou without?", t = "why do you stand outside?";
  const v = verse(t, [change(k, t, "wherefore", "why"), change(k, t, "standest thou", "do you stand"), change(k, t, "without", "outside")]);
  expect(placeNow(k, t, "wherefore")).toBeNull();
  expect(readsAs(k, v, "wherefore", "why")).toBe(true);
  const r = reword(k, v, "wherefore", "for what reason", "Raymond");
  expect(typeof r === "string" ? r : r.text).toBe("for what reason do you stand outside?");
});
