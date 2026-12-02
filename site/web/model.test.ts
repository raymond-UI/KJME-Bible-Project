import { expect, test } from "bun:test";
import { itemsOf, runs, tone, type Book } from "./model";

const book: Book = {
  code: "PHP", name: "Philippians",
  verses: [[1, 1, [["you", "ins", "a", ""], ["pl", "", "", "pl"], [" all", "", "", ""]], [["ye", "", "", ""], [" all", "", "", ""]],
    [["ye", "del", "a", ""], ["you", "ins", "a", ""], [" all", "it", "", ""]], { a: ["ye", "you", "pronoun_pl", "'Ye' meant more than one person."] }, "b1"]],
};
const items = itemsOf(book), byId = new Map(items.map((i) => [i.id, i]));

test("a change is filed under its tier, with an id of verse and change", () => {
  expect(items).toEqual([{ id: "0|a", vi: 0, k: "a", from: "ye", to: "you", cat: "pronoun_pl", why: "'Ye' meant more than one person.", tier: "forms" }]);
  expect(tone("forms")).toBe("t-forms");
});

test("track changes strikes the old word, marks the new one pl, and keeps italics", () => {
  const html = runs(byId, 0, book.verses[0]![4], "track", "0|a");
  expect(html).toContain('<del class="u t-forms on" data-k="0|a">ye</del>');
  expect(html).toContain('<ins class="u t-forms on" data-k="0|a">you</ins><sup class="pl"');
  expect(html).toContain("<i> all</i>");
});

test("the edited text drops the export's own marks; the KJV and old side get none", () => {
  const read = runs(byId, 0, book.verses[0]![2], "read", null);
  expect(read).toBe('<span class="u t-forms" data-k="0|a">you</span><sup class="pl" title="more than one">pl</sup> all');
  expect(runs(byId, 0, book.verses[0]![3], "kjv", null)).toBe("ye all");
  expect(runs(byId, 0, book.verses[0]![2], "old", null)).not.toContain("<sup");
});
