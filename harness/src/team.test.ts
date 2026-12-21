import { expect, test } from "bun:test";
import { applyArgs, bookText, firstError, plainQuestion, savedAs, suggested, teamCards, type BookData } from "./team.js";

const parts = (pre: string, kjv: string, post: string): [string, string, string] => [pre, kjv, post];

test("a question's suggestions become full replacements of the doubted words", () => {
  expect(suggested("Should 'in' become 'by'?", parts("the nations shall ", "bless themselves in him", ", and in him"))).toEqual(["bless themselves by him"]);
  expect(suggested("Should 'of' stay in 'receive of mine' (meaning 'receive from what is mine'), or become 'from'?", parts("he shall ", "receive of mine", ", and"))).toEqual(["receive from mine"]);
  // Words past the doubted ones that the suggestion repeats are trimmed off.
  expect(suggested("Should 'loved not their lives' read 'did not love their lives'?", parts("and they ", "loved not", " their lives"))).toEqual(["did not love"]);
  expect(suggested("Should 'Ask of me' become 'Ask me'?", parts("", "Ask of me", ", and I shall give"))).toEqual(["Ask me"]);
  expect(suggested("Should 'Vale' change to 'valley' or 'lowland'?", parts("in the ", "Vale", " of"))).toEqual(["Valley", "Lowland"]);
  // A meaning in brackets isn't a suggestion, and a question naming none gives none.
  expect(suggested("Will a modern reader take 'rolls' (the records) as bread?", parts("the ", "rolls", "."))).toEqual([]);
});

test("a question loses its bookkeeping", () => {
  expect(plainQuestion("Should 'hold' become 'held', given that g-hold-keep marks 'hold fast' as KEEP? (also doubted by translator-clarity; a reviewer objected)"))
    .toBe("Should 'hold' become 'held'?");
});

const data: BookData = {
  run: { id: "main-JER" },
  decisions: [
    {
      batch: "JER.33.b02", status: "open", passage: "Jeremiah 33:12–13", question: "q", context: "c", settled: [{ from: "unto", to: "to", verse: "JER.33.12" }],
      questions: [
        { verse: "JER.33.13", ref: "33:13", kjv: "vale", chosen: -1, choices: [
          { kjv: "vale", wording: null, recommended: true, parts: ["in the cities of the ", "vale", ""] },
          { kjv: "vale", wording: "Valley", category: "archaic_word", recommended: false, parts: ["in the cities of the ", "Valley", ""] },
        ] },
        { verse: "JER.33.13", ref: "33:13", kjv: "telleth", chosen: -1, choices: [
          { kjv: "telleth", wording: null, recommended: false, parts: ["him that ", "telleth", " them"] },
          { kjv: "telleth them", wording: "counts them", category: "archaic_ending", recommended: true, parts: ["him that ", "counts them", ""] },
        ] },
      ],
      judge: { reason: "r", answer: [{ verse_id: "JER.33.13", kjv: "vale", choice: 1, wording: null }, { verse_id: "JER.33.13", kjv: "telleth", choice: 1, wording: null }] },
    },
    {
      batch: "JER.41.b04", status: "resolved", passage: "Jeremiah 41", question: "q", context: "c", settled: [],
      questions: [{ verse: "JER.41.16", ref: "41:16", kjv: "brought again", chosen: 0, choices: [
        { kjv: "brought again", wording: null, recommended: true, parts: ["whom he had ", "brought again", " from Gibeon"] },
        { kjv: "brought again", wording: "brought back", recommended: false, parts: ["whom he had ", "brought back", " from Gibeon"] },
      ] }],
      judge: { reason: "Plain enough.", answer: [{ verse_id: "JER.41.16", kjv: "brought again", choice: 0, wording: null }] },
    },
    { batch: "JER.39.b03", status: "open", passage: "Jeremiah 39", question: "merge", context: "", settled: [], questions: [] },
    { batch: "JER.3.b02", status: "open", passage: "Jeremiah 3", question: "q", context: "", settled: [], questions: [{ verse: "JER.3.7", ref: "3:7", kjv: "Turn thou unto me", chosen: -1, choices: [
      { kjv: "Turn thou unto me", wording: null, recommended: true, parts: ["And I said, Turn you unto me.", "", ""] },
    ] }] },
  ],
  words: [{ id: "Q-empty", status: "open", forms: ["x"], answer: null, verses: [] }, {
    id: "Q-wax-feeble", status: "open", forms: ["wax feeble"], answer: null,
    verses: [{ verse: "JER.6.24", ref: "Jeremiah 6:24", kjv: "wax feeble", status: "open", question: "Should 'wax feeble' become 'grow feeble'? (a reviewer objected)", parts: ["our hands ", "wax feeble", ""] }],
    judge: { reason: "r", answer: [{ verse_id: "JER.6.24", kjv: "wax feeble", wording: "grow feeble" }] },
  }],
};

test("open passages and words become cards with the judge's answer, and Raymond's rulings become practice", () => {
  const cards = teamCards(data, "JER");
  expect(cards.map((c) => c.id)).toEqual(["P:JER.33.b02", "P:JER.41.b04#practice", "W:Q-wax-feeble"]);
  const [p, practice, w] = cards;
  expect(p!.spots).toEqual([{ key: "JER.33.13|vale", judge: "Valley" }, { key: "JER.33.13|telleth", judge: "counts them" }]);
  expect(p!.seq).toBe(33013);
  expect(practice).toMatchObject({ practice: true, spots: [{ key: "JER.41.16|brought again", ruled: null }], note: "Plain enough." });
  expect(w!.spots).toEqual([{ key: "JER.6.24|wax feeble", judge: "grow feeble" }]);
  expect((w!.view as any).spots[0].options).toEqual([
    { wording: null, label: "wax feeble", parts: ["our hands ", "wax feeble", ""] },
    { wording: "grow feeble", label: "grow feeble", parts: ["our hands ", "grow feeble", ""] },
  ]);
  expect((w!.view as any).question).toBe("Should 'wax feeble' become 'grow feeble'?");
});

test("what Raymond confirmed in bulk, not one by one, isn't practice", () => {
  const bulk: BookData = { ...data, decisions: data.decisions.map((d) => (d.status === "resolved" ? { ...d, bulk: true } : d)), words: [{
    id: "Q-vale", status: "answered", bulk: true, forms: ["vale"], answer: [{ kjv: "vale", wording: "Valley" }],
    verses: [{ verse: "JER.33.13", ref: "33:13", kjv: "vale", question: "q", status: "answered", parts: ["of the ", "Valley", ", and"] }],
  }] };
  expect(teamCards(bulk, "JER").filter((c) => c.practice)).toEqual([]);
});

test("a word Raymond ruled is practice that keeps the KJV words, offering his wording though the verse already has it", () => {
  const ruled: BookData = { run: { id: "main-JER" }, decisions: [], words: [{
    id: "Q-vale", status: "answered", forms: ["vale"], answer: [{ kjv: "vale", wording: "Valley" }],
    verses: [{ verse: "JER.33.13", ref: "33:13", kjv: "vale", question: "Should 'the vale' become 'valley'?", status: "answered", parts: ["of the ", "Valley", ", and"] }],
  }] };
  const [card] = teamCards(ruled, "JER");
  expect(card).toMatchObject({ id: "W:Q-vale#practice", spots: [{ key: "JER.33.13|vale", ruled: "Valley" }] });
  const spot = (card!.view as any).spots[0];
  expect(spot.parts).toEqual(["of the ", "vale", ", and"]);
  expect(spot.options.slice(0, 2)).toEqual([
    { wording: null, label: "vale", parts: ["of the ", "vale", ", and"] },
    { wording: "Valley", label: "Valley", parts: ["of the ", "Valley", ", and"] },
  ]);
});

test("a decided card is saved with the commands the viewer uses, by the helpers who decided it", () => {
  const passage = applyArgs({ id: "P:JER.33.b02", book: "JER", run: "main-JER", kind: "passage", spots: [
    { key: "JER.33.13|vale", wording: "valley", by: ["Grace"] }, { key: "JER.33.13|telleth", wording: "Counts them", by: ["Grace", "Tom"] },
  ] }, data);
  expect(passage.slice(0, 5)).toEqual(["resolve", "--run", "main-JER", "--batch", "JER.33.b02"]);
  expect(JSON.parse(passage[6]!)).toEqual([
    { verse_id: "JER.33.13", kjv: "vale", wording: "Valley", category: "archaic_word" },
    { verse_id: "JER.33.13", kjv: "telleth them", wording: "counts them", category: "archaic_ending" },
  ]);
  expect(passage.slice(7)).toEqual(["--by", "team: Grace, Tom"]);
  const word = applyArgs({ id: "W:Q-wax-feeble", book: "JER", run: "main-JER", kind: "word", spots: [{ key: "JER.6.24|wax feeble", wording: null, by: ["Ada"] }] }, data);
  expect(word).toEqual(["answer-question", "--run", "main-JER", "--question", "Q-wax-feeble", "--answers", JSON.stringify([{ verse_id: "JER.6.24", kjv: "wax feeble", wording: null }]), "--by", "team: Ada"]);
});

test("a save that fails because Raymond already ruled counts as done; wording that doesn't fit goes to him", () => {
  expect(savedAs(true, "Resolved")).toBe("saved");
  expect(savedAs(false, "Error: no open escalation for JER.3.b02\n    at x")).toBe("ruled");
  const out = "Error: JER.3.7: \"Turn thou unto me\" is not in the provisional text\n    at checkedAnswers";
  expect(savedAs(false, out)).toBe("failed");
  expect(firstError(out)).toBe("Error: JER.3.7: \"Turn thou unto me\" is not in the provisional text");
  expect(savedAs(false, "Error: JER.3.b02.human: JER.3.7 kjv-form: archaic form left in\n    at x")).toBe("retry");
  expect(savedAs(false, "Error: JER.3.7 kjv-form: archaic form left in\n    at x")).toBe("failed");
});

test("a save that fails for any other reason is tried again on the next sync", () => {
  expect(savedAs(false, "Error: glossary.json is in use by process 412; wait for it to finish")).toBe("retry");
  expect(savedAs(false, "Segmentation fault")).toBe("retry");
  expect(savedAs(false, "")).toBe("retry");
});

test("a book's draft text goes to the site chapter by chapter, each verse as it reads now", () => {
  const verse = (ch: number, v: number, ...t: string[]) => ({ ch, v, runs: { read: t.map((x) => ({ t: x })) } });
  expect(bookText({ verses: [verse(2, 1, "And it came"), verse(1, 1, "In the ", "beginning"), verse(1, 2, "And the earth")] })).toEqual([
    { ch: 1, verses: [[1, "In the beginning"], [2, "And the earth"]] },
    { ch: 2, verses: [[1, "And it came"]] },
  ]);
  expect(bookText({})).toEqual([]);
});
