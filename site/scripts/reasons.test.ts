import { expect, test } from "bun:test";
import { readerReason } from "./reasons";

test("reasons lose rule numbers, glossary ids and their leftovers", () => {
  expect(readerReason("R3: glossary entry g-unto-to gives 'to' for direction (R3).", "archaic_word", "unto", "to")).toBe("The glossary gives 'to' for direction.");
  expect(readerReason("'wot' is no longer in common use; the glossary g-wot-know gives 'know'.", "archaic_word", "wot", "know")).toBe("'wot' is no longer in common use; the glossary gives 'know'.");
  expect(readerReason("Same word, kept consistent (P7).", "archaic_word", "a", "b")).toBe("Same word, kept consistent.");
  expect(readerReason("Thinketh is modernized to thinks .", "verb_form", "thinketh", "thinks")).toBe("Thinketh is modernized to thinks.");
});

test("mechanical changes get a plain sentence with the real words", () => {
  expect(readerReason("Mechanical update (R1)", "pronoun_sg", "thee", "you")).toBe("'Thee' meant one person. It becomes 'you', marked sg.");
  expect(readerReason("Mechanical update (R2)", "verb_form", "hath", "has")).toBe("An old verb form: 'hath' is now 'has'.");
});
