import { expect, test } from "bun:test";
import { droppedSubject, lookupSummary } from "./viewer.js";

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
