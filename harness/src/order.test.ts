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
  expect(found("Saying, Say ye, His disciples came by night")).toEqual(["command: Say ye"]);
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

test("the noun 'art' stays, and C4 accepts it; the verb still becomes 'are'", () => {
  const kjv = "Forasmuch then as we are the offspring of God, we ought not to think that the Godhead is like unto gold, or silver, or stone, graven by art and man’s device.";
  const v = verse("ACT.17.29", kjv);
  expect(v.mechanical.text).toContain("graven by art and");
  expect(fails(check("ACT.17.29", kjv, v.mechanical.text))).toEqual([]);
  expect(verse("EXO.30.25", "an ointment compound after the art of the apothecary").mechanical.text).toContain("the art of");
  expect(verse("2CH.16.14", "spices prepared by the apothecaries’ art: and they").mechanical.text).toContain("apothecaries’ art");
  expect(verse("PSA.3.3", "But thou, O LORD, art a shield for me").mechanical.text).toBe("But you, O LORD, are a shield for me");
});

test("a locked word keeps its stem but takes the modern ending (R2)", () => {
  const locked = readJson(join(import.meta.dir, "..", "..", "data", "locked-terms.json"));
  const kjv = "Who shall lay any thing to the charge of God’s elect? It is God that justifieth.";
  const v = pretagVerse({ id: "ROM.8.33", book: "ROM", chapter: 8, verse: 33, text: kjv, italics: [], paragraph_start: false }, tables, locked, glossary);
  expect(v.mechanical.text).toEndWith("It is God that justifies.");
  const r = materialize({ verses: [{ id: "ROM.8.33", text: v.mechanical.text, changes: [] }] }, { id: "t", batch_id: "b", author: "t", attempt: 1 }, [v], tables, glossary);
  expect(r.report.results.filter((x) => x.severity === "hard").map((x) => x.check)).toEqual([]);
});

test("a name ending in -eth keeps the name check (C9)", () => {
  const kjv = "And David said unto Mephibosheth, Fear not.";
  const v = verse("2SA.9.7", kjv);
  expect(v.pretag.some((p) => p.text === "Mephibosheth")).toBe(false);
  const r = materialize({ verses: [{ id: "2SA.9.7", text: "And David said to Mephiboshet, Do not fear.", changes: [] }] }, { id: "t", batch_id: "b", author: "t", attempt: 1 }, [v], tables, glossary);
  expect(r.report.results.some((x) => x.check === "C9" && x.detail.includes("Mephibosheth"))).toBe(true);
});

test("ordinals are not verb forms", () => {
  expect(verse("GEN.8.14", "on the seven and twentieth day of the month").pretag.some((p) => p.tag === "verb_form")).toBe(false);
});

test("-est verbs without thou nearby are updated from the table (R2)", () => {
  const v = verse("PSA.44.24", "Wherefore hidest thy face, and forgettest our affliction?");
  expect(v.mechanical.text).toContain("forget our affliction");
  expect(v.mechanical.text).toContain("hide your face");
});

test("old past forms take the modern form, and thou forms follow the same ruling (R2)", () => {
  const v = verse("EXO.32.19", "And Moses spake, and brake them, and gat him up");
  expect(v.mechanical.text).toBe("And Moses spoke, and broke them, and got him up");
  expect(v.pretag.filter((p) => p.tag === "verb_form").map((p) => p.mandatory_update)).toEqual(["spoke", "broke", "got"]);
  expect(verse("PSA.89.3", "thou swarest unto David").mechanical.text).toBe("you swore unto David");
  expect(verse("GEN.3.17", "Because thou hast hearkened").mechanical.text).toContain("hearkened");
  expect(verse("JER.22.21", "thou hearkenedst not").mechanical.text).toBe("you listened not");
});

test("an untabled -eth form left unchanged is a warning (C4)", () => {
  const v = verse("TST.1.1", "He that zzzeth shall live.");
  expect(v.pretag.find((p) => p.text === "zzzeth")?.mandatory_update).toBeNull();
  const r = materialize({ verses: [{ id: "TST.1.1", text: "He that zzzeth shall live.", changes: [] }] }, { id: "t", batch_id: "b", author: "t", attempt: 1 }, [v], tables, glossary);
  expect(r.report.results.find((x) => x.check === "C4")?.severity).toBe("warning");
});

test("a kept word counts as a use of its KEEP sense", async () => {
  const { keptSenses } = await import("./pipeline.js");
  const g = new Glossary(join(mkdtempSync(join(tmpdir(), "kjme-")), "g.json"), 3);
  g.entries = [
    { id: "g-stay-keep", kjv_form: "stay", sense: "remain", update: "KEEP", category: "keep", status: "proposed" },
    { id: "g-stay-refrain", kjv_form: "stay", sense: "hold back", update: "refrain", category: "shifted_meaning", status: "proposed" },
  ];
  const kept = pretagVerse({ id: "GEN.19.17", book: "GEN", chapter: 19, verse: 17, text: "neither stay thou in all the plain", italics: [], paragraph_start: false }, tables, NONE, g);
  expect(keptSenses([kept], [{ id: "GEN.19.17", text: "", changes: [] }] as any, g)).toEqual(["g-stay-keep"]);
  const s = kept.pretag.find((p) => p.text === "stay")!;
  expect(keptSenses([kept], [{ id: "GEN.19.17", text: "", changes: [{ kjv: { start: s.start, end: s.end, text: "stay" } }] }] as any, g)).toEqual([]);
});

test("an escalate-only term changed per a human's ruling needs no new flag (C5)", () => {
  const g = new Glossary(join(mkdtempSync(join(tmpdir(), "kjme-")), "g.json"), 3);
  const kjv = "These are spots in your feasts of charity.";
  const lockedE = { locked: [], escalate_only: [{ term: "charity" }] };
  const v = pretagVerse({ id: "JUD.1.12", book: "JUD", chapter: 1, verse: 12, text: kjv, italics: [], paragraph_start: false }, tables, lockedE, g);
  const run = (gid: string | null) => materialize({ verses: [{ id: "JUD.1.12", text: "These are spots in your feasts of love.", changes: [{ kjv: "charity", update: "love", category: "shifted_meaning", reason: "R4", glossary_id: gid, uncertain: false, evidence: [] } as RawChange] }] },
    { id: "t", batch_id: "b", author: "t", attempt: 1 }, [v], tables, g).report.results.filter((r) => r.check === "C5");
  expect(run(null)).toHaveLength(1);
  const [rid] = g.rule([{ verse_id: "JUD.1.12", kjv: "charity", wording: "love" }], "Raymond", "D-1");
  expect(run(rid!)).toHaveLength(0);
  // The ruling covers JUD.1.12 only: the same change elsewhere still needs the flag.
  const other = pretagVerse({ id: "1CO.8.1", book: "1CO", chapter: 8, verse: 1, text: "Knowledge puffeth up, but charity edifieth.", italics: [], paragraph_start: false }, tables, lockedE, g);
  const elsewhere = materialize({ verses: [{ id: "1CO.8.1", text: "Knowledge puffs up, but love edifieth.", changes: [{ kjv: "charity", update: "love", category: "shifted_meaning", reason: "R4", glossary_id: rid!, uncertain: false, evidence: [] } as RawChange] }] },
    { id: "t", batch_id: "b", author: "t", attempt: 1 }, [other], tables, g).report.results.filter((r) => r.check === "C5");
  expect(elsewhere).toHaveLength(1);
});

test("C2 places a change on the occurrence the text altered, not the first (A1-6)", () => {
  const kjv = "In the beginning was the Word, and the Word was with God, and the Word was God.";
  const r = check("JHN.1.1", kjv, "In the beginning was the Word, and the Word was with God, and the Word is God.",
    [{ kjv: "was", update: "is", category: "verb_form", reason: "test", glossary_id: null, uncertain: false, evidence: [] } as RawChange]);
  expect(r.report.results.filter((x) => x.check === "C2")).toEqual([]);
  expect(r.candidate.verses[0].changes[0].kjv.start).toBe(kjv.lastIndexOf("was"));
});

test("MAT.6.9 is pinned: the draft says 'which are', and only the glossary's which/who sense makes it 'who are' (A2-S8)", () => {
  const kjv = "After this manner therefore pray ye: Our Father which art in heaven, Hallowed be thy name.";
  const v = verse("MAT.6.9", kjv);
  expect(v.mechanical.text).toContain("Our Father which are in heaven");
  expect(v.mechanical.text).toContain("Hallowed be your name.");
});

test("a capital word inside a glossary form that changes is not a name (C9)", () => {
  const g = new Glossary(join(mkdtempSync(join(tmpdir(), "kjme-")), "g.json"), 3);
  g.addSeeds([
    { id: "g-holyghost-holyspirit", kjv_form: "Holy Ghost", sense: "the Holy Spirit", update: "Holy Spirit", category: "shifted_meaning", status: "ratified" },
    { id: "g-unto-to", kjv_form: "unto", sense: "to", update: "to", category: "archaic_word", status: "ratified" },
  ] as any);
  const run = (id: string, kjv: string, text: string) => {
    const v = pretagVerse({ id, book: id.slice(0, 3), chapter: 1, verse: 1, text: kjv, italics: [], paragraph_start: false }, tables, NONE, g);
    return materialize({ verses: [{ id, text, changes: [] }] }, { id: "t", batch_id: "b", author: "t", attempt: 1 }, [v], tables, g)
      .report.results.filter((x) => x.check === "C9");
  };
  expect(run("ROM.5.5", "by the Holy Ghost which is given", "by the Holy Spirit which is given")).toEqual([]);
  expect(run("GEN.12.7", "and said, Unto thy seed will I give", "and said, To your seed will I give")).toEqual([]);
  expect(run("GEN.12.4", "and Lot went with him", "and Lit went with him").length).toBe(1);
});
