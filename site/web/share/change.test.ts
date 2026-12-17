import { expect, test } from "bun:test";
import { itemsOf, type Book } from "../model";
import { changeSubject, shareReason } from "./change";

const book: Book = { code: "PHP", name: "Philippians", verses: [
  [2, 25, [], [], [["he ministered ", "", "", ""], ["", "", "", "pl"], ["unto", "del edit", "c2", ""], ["to", "ins edit", "c2", ""], [" my ", "", "", ""], ["wants", "del edit", "c1", ""], ["needs", "ins edit", "c1", ""], [".", "", "", ""]],
    { c1: ["wants", "needs", "shifted_meaning", "KJV 'wants' means needs (χρεία), while modern 'wants' means desires."], c2: ["unto", "to", "archaic_word", "The glossary gives 'to'."] }, "b"],
  [4, 3, [], [], [["And I ", "", "", ""], ["intreat thee", "del edit", "c2,c3", ""], ["entreat you", "ins edit", "c2,c3", ""], [" also", "", "", ""]], { c3: ["thee", "you", "pronoun_sg", "'Thee' meant one person. It becomes 'you', marked sg."] }, "b"],
] };
const [wants, , thee] = itemsOf(book);

test("a change is shared in its verse, with the other changes already made and a link to it", () => {
  const s = changeSubject(book, wants!).shares[0]!;
  expect(s.message).toBe("“wants” in Philippians 2:25 is now “needs”. https://kjmebible.com/?book=PHP#2:25");
  expect(s.picture).toMatchObject({ before: "he ministered to my ", words: [{ t: "wants" }, { t: " " }, { t: "needs" }], after: ".", ref: "Philippians 2:25" });
  expect(s.picture.why).toBe("KJV “wants” means needs, while modern “wants” means desires.");
});

test("two changes struck out together are shared as the text shows them", () => {
  expect(changeSubject(book, thee!).shares[0]!.picture).toMatchObject({ before: "And I ", words: [{ t: "intreat thee" }, { t: " " }, { t: "entreat you" }], after: " also" });
});

test("a reason about our own glossary or marks stays off the picture", () => {
  expect(shareReason("The glossary gives 'to'.")).toBeUndefined();
  expect(shareReason("'Thee' meant one person. It becomes 'you', marked sg.")).toBeUndefined();
  expect(shareReason("It's a reader's word: 'wot' is no longer used.")).toBe("It's a reader's word: “wot” is no longer used.");
});
