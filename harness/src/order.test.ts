import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bePerfects, inversions, pairPronouns } from "./order.js";
import { pretagVerse, spellingOf, type Tables } from "./pretag.js";
import { materialize, type RawChange } from "./checks.js";
import { Glossary } from "./glossary.js";
import { tokenize } from "./text.js";
import { readJson } from "./util.js";

const tables: Tables = readJson(join(import.meta.dir, "..", "..", "data", "archaic-forms.json"));
const glossary = new Glossary(join(mkdtempSync(join(tmpdir(), "kjme-")), "g.json"), 3);
const NONE = { locked: [], escalate_only: [] };
const verse = (id: string, text: string) => pretagVerse({ id, book: id.slice(0, 3), chapter: 1, verse: 1, text, italics: [], paragraph_start: false }, tables, NONE, glossary);
const found = (s: string) => inversions(tokenize(s)).map((x) => `${x.kind}: ${tokenize(s)[x.verb]!.text} ${tokenize(s)[x.pronoun]!.text}`);

test("a subject pronoun after its full verb is found, and told apart as a question or a command", () => {
  expect(found("why then call ye me Naomi, seeing the LORD hath testified against me?")).toEqual(["question: call ye"]);
  expect(found("But, beloved, remember ye the words which were spoken")).toEqual(["command: remember ye"]);
  expect(found("return thou after thy sister in law.")).toEqual(["command: return thou"]);
  expect(found("Knowest thou not this?")).toEqual(["question: Knowest thou"]);
});

test("auxiliaries, conjunctions, names and object pronouns are left alone", () => {
  expect(found("why will ye go with me?")).toEqual([]);
  expect(found("But ye, beloved, building up yourselves")).toEqual([]);
  expect(found("Lord, thou knowest all things")).toEqual([]);
  expect(found("O LORD thou hast searched me")).toEqual([]);
  expect(found("I say unto you, ye shall")).toEqual([]);
  expect(found("Blessed are ye when men shall revile you")).toEqual([]);
  expect(found("under whose wings thou art come to trust")).toEqual([]);
  expect(found("With the merciful thou wilt shew thyself merciful")).toEqual([]);
  expect(found("What day thou buyest the field")).toEqual([]);
});

test("a blessing is a wish, and a colon ends the clause a question is looked for in", () => {
  expect(found("Blessed be thou of the LORD, my daughter")).toEqual(["wish: be thou"]);
  expect(found("Thou tellest my wanderings: put thou my tears into thy bottle: are they not in thy book?")).toEqual(["command: put thou"]);
});

test("old spellings of the same word are modernised, and 'an' becomes 'a' before a sounded h", () => {
  const at = (s: string, w: string) => spellingOf(tokenize(s), tokenize(s).findIndex((t) => t.text === w), tables);
  expect(at("Intreat me not to leave thee", "Intreat")).toBe("entreat");
  expect(at("she was stedfastly minded", "stedfastly")).toBe("steadfastly");
  expect(at("if I should have an husband also", "an")).toBe("a");
  expect(at("such an one", "an")).toBe("a");
  expect(at("in an hour", "an")).toBeNull();
  expect(at("an angel", "an")).toBeNull();
});

test("the mechanical draft carries the spellings and keeps the token count", () => {
  const v = verse("RUT.1.12", "if I should have an husband also to night, and should also bear sons; Intreat me not");
  expect(v.mechanical.text).toBe("if I should have a husband also to night, and should also bear sons; Entreat me not");
  expect(v.warnings).toEqual([]);
});

test("a command may drop its own subject; any other change in count fails", () => {
  const ps = [{ i: 3 }, { i: 7 }];
  expect(pairPronouns(ps, [10], new Set([3]))).toEqual({ pairs: [[{ i: 7 }, 10]], dropped: [{ i: 3 }] });
  expect(pairPronouns(ps, [10], new Set())).toBeNull();
  expect(pairPronouns(ps, [10, 11, 12], new Set([3]))).toBeNull();
});

const check = (id: string, kjv: string, text: string, changes: RawChange[] = []) => {
  const v = verse(id, kjv);
  return materialize({ verses: [{ id, text, changes }] }, { id: "t", batch_id: "b", author: "t", attempt: 1 }, [v], tables, glossary);
};
const fails = (r: ReturnType<typeof check>) => r.report.results.filter((x) => x.severity === "hard").map((x) => x.check);

test("C12 fails the bare pronoun swap and passes a reordered question", () => {
  const kjv = "why then call ye me Naomi?";
  expect(fails(check("RUT.1.21", kjv, "why then call you me Naomi?"))).toEqual(["C12"]);
  const ok = check("RUT.1.21", kjv, "why then do you call me Naomi?", [{ kjv: "call ye me", update: "do you call me", category: "syntax", reason: "Inverted question (R5)." }]);
  expect(fails(ok)).toEqual([]);
  expect(ok.candidate.verses[0]!.pronoun_marks).toHaveLength(1);
});

test("a command that drops its subject keeps the number, on the verb", () => {
  const r = check("JUD.1.17", "But, beloved, remember ye the words", "But, beloved, remember the words",
    [{ kjv: "remember ye", update: "remember", category: "syntax", reason: "Command with its subject after the verb (R5)." }]);
  expect(fails(r)).toEqual([]);
  const [m] = r.candidate.verses[0]!.pronoun_marks;
  expect("But, beloved, remember the words".slice(m!.start, m!.end)).toBe("remember");
  expect(m!.number).toBe("pl");
});

test("a capitalised word the spelling table changes is not taken for a name (C9)", () => {
  const r = check("RUT.1.16", "And Ruth said, Intreat me not to leave thee", "And Ruth said, Entreat me not to leave you");
  expect(fails(r)).toEqual([]);
});

const perfects = (s: string) => bePerfects(tokenize(s)).map((x) => tokenize(s).slice(x.be, x.participle + 1).map((t) => t.text).join(" "));

test("perfects formed with 'be' are found; adjectives and passives are not", () => {
  expect(perfects("the hand of the LORD is gone out against me")).toEqual(["is gone"]);
  expect(perfects("For there are certain men crept in unawares")).toEqual(["are certain men crept"]);
  expect(perfects("when they were come to Bethlehem")).toEqual(["were come"]);
  expect(perfects("that he is risen from the dead")).toEqual(["is risen"]);
  expect(perfects("my strength is gone")).toEqual([]);
  expect(perfects("would ye tarry for them till they were grown?")).toEqual([]);
  expect(perfects("and it was returned to him")).toEqual([]);
  expect(perfects("There is a lad here")).toEqual([]);
});

test("C13 fails a 'be' perfect left in, and passes 'have'", () => {
  const kjv = "the hand of the LORD is gone out against me.";
  expect(fails(check("RUT.1.13", kjv, "the hand of the LORD is gone out against me."))).toEqual(["C13"]);
  expect(fails(check("RUT.1.13", kjv, "the hand of the LORD has gone out against me.",
    [{ kjv: "is gone", update: "has gone", category: "verb_form", reason: "Perfect formed with 'be' (R5)." }]))).toEqual([]);
});
