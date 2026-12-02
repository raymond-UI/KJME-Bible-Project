import { expect, test } from "bun:test";
import type { WordQuestion } from "./types";
import { changeAll, keepAll, uniform, wordAnswers, wordParts } from "./words";

const w: WordQuestion = {
  id: "Q-ass", key: "ass", status: "open", forms: ["asses", "ass"], escalations: ["E1", "E2"], answer: null,
  verses: [
    { verse: "GEN.30.43", ref: "Genesis 30:43", batch: "GEN.30.b10", kjv: "asses", question: "donkeys?", status: "open", parts: ["and camels, and ", "asses", "."] },
    { verse: "GEN.44.13", ref: "Genesis 44:13", batch: "GEN.44.b03", kjv: "ass", question: "donkey?", status: "open", parts: ["every man his ", "ass", ","] },
  ],
};

test("nothing is answered until every verse is", () => {
  expect(wordAnswers(w, {})).toBeNull();
  expect(wordAnswers(w, { "GEN.30.43|asses": "donkeys" })).toBeNull();
});

test("keep everywhere and change everywhere answer each form in every verse", () => {
  expect(wordAnswers(w, keepAll(w))!.map((a) => a.wording)).toEqual([null, null]);
  const a = wordAnswers(w, changeAll(w, { asses: "donkeys", ass: " donkey " }))!;
  expect(a).toEqual([{ verse_id: "GEN.30.43", kjv: "asses", wording: "donkeys" }, { verse_id: "GEN.44.13", kjv: "ass", wording: "donkey" }]);
  expect(uniform(a)).toBe(true);
  expect(wordAnswers(w, changeAll(w, { asses: "donkeys" }))).toBeNull();
});

test("typing the word itself keeps it, and the verse reads with the pick", () => {
  expect(wordAnswers(w, { "GEN.30.43|asses": "Asses", "GEN.44.13|ass": null })!.map((a) => a.wording)).toEqual([null, null]);
  expect(wordParts(w.verses[1]!, "donkey").join("")).toBe("every man his donkey,");
  expect(wordParts(w.verses[1]!, null).join("")).toBe("every man his ass,");
});

test("one form answered two ways is not uniform", () => {
  const two = { ...w, verses: [w.verses[1]!, { ...w.verses[1]!, verse: "GEN.22.3" }] };
  expect(uniform(wordAnswers(two, { "GEN.44.13|ass": "donkey", "GEN.22.3|ass": null })!)).toBe(false);
});
