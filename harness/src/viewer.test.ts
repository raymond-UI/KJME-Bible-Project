import { expect, test } from "bun:test";
import { droppedSubject, lookupSummary, openCards, wordsFor } from "./viewer.js";

test("lookup summaries read dictionary entries and verse hits alike", () => {
  const dict = { results: [{ source: "webster-1828.json", entries: [{ headword: "DIFFERENCE", text: "The state of being unlike." }] }] };
  expect(lookupSummary(dict)).toBe("Webster 1828: The state of being unlike.");
  expect(lookupSummary({ results: [{ verse_id: "JUD.1.22", kjv: "making a difference" }] })).toBe("JUD.1.22: making a difference");
  expect(lookupSummary({ results: [] })).toBe("Nothing found.");
  expect(lookupSummary({ lemma: "διακρίνω", strongs: "G1252", definition: "to separate" })).toBe("διακρίνω (G1252): to separate");
});

test("rule codes are read from the rule documents with a title and a short definition", async () => {
  const { headedRules, tableRules, ruleBook } = await import("./rules.js");
  expect(headedRules("## R4. Shifted meaning (P1)\n\nA word whose **modern** meaning differs must change.\n\n- more\n", "R"))
    .toEqual({ R4: { title: "Shifted meaning", text: "A word whose modern meaning differs must change." } });
  expect(headedRules("## R7. Locked\n\nSee `x.json`.\n\n- **`locked`:** never changed.\n- escalated.\n", "R").R7!.text).toBe("locked: never changed. escalated.");
  expect(tableRules("| P1 | **Meaning never changes.** The update means what the KJV means. | quote |", "P"))
    .toEqual({ P1: { title: "Meaning never changes", text: "The update means what the KJV means." } });
  expect(tableRules("| **S1** Minimality | 0.4 | Only required changes. | Many. |", "[GS]").S1).toEqual({ title: "Minimality", text: "Only required changes." });
  const book = ruleBook(`${import.meta.dir}/../..`);
  expect(Object.keys(book)).toEqual(expect.arrayContaining(["P1", "R4", "R12", "G1", "S4"]));
});

test("a number mark may sit on a command's verb when the change dropped its subject", () => {
  const text = "But, beloved, remember the words";
  const m = { start: text.indexOf("remember"), end: text.indexOf("remember") + 8 };
  expect(droppedSubject([{ kjv: { text: "remember ye" }, update: { start: m.start, end: m.end } }], m)).toBe(true);
  expect(droppedSubject([{ kjv: { text: "remember" }, update: { start: m.start, end: m.end } }], m)).toBe(false);
});

test("doubted words export one card per question, open while any verse is, and an answered verse marks its new wording", () => {
  const src = new Map([["GEN.30.43", { text: "and camels, and asses." }], ["GEN.44.13", { text: "loaded every man his ass," }]]) as any;
  const esc = (id: string, batch: string, verse: string, kjv: string, more = {}) => ({ id, batch_id: batch, trigger: "doubt_question", question_id: "Q-ass", status: "open", question: `${verse} "${kjv}" was kept, but a translator doubted it: donkey?`, disputed: [{ verse_id: verse, kjv }], ...more });
  const accepted = { "GEN.30.43": { text: "and camels, and donkeys." }, "GEN.44.13": { text: "loaded every man his ass," } };
  const es = [esc("E1", "GEN.30.b10", "GEN.30.43", "asses", { status: "resolved", answers: [{ verse_id: "GEN.30.43", kjv: "asses", wording: "donkeys" }] }), esc("E2", "GEN.44.b03", "GEN.44.13", "ass"), { id: "E3", trigger: "no_eligible", batch_id: "GEN.1.b01" }];
  const [w, ...rest] = wordsFor(es, accepted, src);
  expect(rest).toEqual([]);
  expect(w).toMatchObject({ id: "Q-ass", status: "open", forms: ["asses", "ass"], escalations: ["E1", "E2"] });
  expect(w!.verses.map((v) => v.parts)).toEqual([["and camels, and ", "donkeys", "."], ["loaded every man his ", "ass", ","]]);
  expect(w!.verses[0]!.question).toBe("donkey?");
  expect(w).not.toHaveProperty("bulk");
  // A word confirmed in bulk says so, so it isn't shown to helpers as a ruling.
  expect(wordsFor([{ ...es[0]!, bulk: true }], accepted, src)[0]).toMatchObject({ status: "resolved", bulk: true });
});

test("a book's open cards count held passages, doubted words and drift groups still open", () => {
  const s = (status: string) => ({ status });
  expect(openCards({ decisions: [s("open"), s("resolved")], words: [s("open")], drifts: [s("open"), s("resolved")] })).toBe(3);
});
