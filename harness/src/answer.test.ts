import { expect, test } from "bun:test";
import { applyAnswers, choicesFor, chosenIndex, place, split, substitute, type Comment, type Drafted } from "./answer.js";
import { askedAbout, type CandVerse, type Change } from "./checks.js";

const KJV = "And the angels which kept not their first estate, but left their own habitation, he hath reserved unto judgment.";
const PROV = "And the angels which kept not their first estate, but left their own habitation, he has reserved to judgment.";
const d = { verse_id: "JUD.1.6", kjv: "first estate" };

function change(id: string, text: string, from: string, to: string): Change {
  const ks = KJV.indexOf(from), us = text.indexOf(to);
  return { id, verse_id: d.verse_id, kjv: { start: ks, end: ks + from.length, text: from }, update: { start: us, end: us + to.length, text: to },
    category: "shifted_meaning", reason: "r", glossary_id: null, uncertain: false, evidence: [], auto: false };
}
const verse = (text: string, changes: Change[]): CandVerse => ({ id: d.verse_id, text, pronoun_marks: [], italics: [], changes });
const draft = (to: string) => { const t = PROV.replace("first estate", to); return verse(t, [change("c1", t, "first estate", to)]); };
const prov = verse(PROV, [change("c0", PROV, "unto", "to")]);

test("a KJV span is placed in a draft only while the draft keeps it", () => {
  expect(PROV.slice(place(KJV, PROV, "first estate")!.start, place(KJV, PROV, "first estate")!.end)).toBe("first estate");
  expect(place(KJV, PROV.replace("first estate", "first position"), "first estate")).toBeNull();
  expect(split(KJV, PROV, "First estate", "first state")![1]).toBe("first state");
  expect(substitute(KJV, PROV, "first estate", "first state")).toBe(PROV.replace("estate", "state"));
});

test("answers rewrite only the disputed words, keeping the settled edits", () => {
  const kjv = new Map([[d.verse_id, KJV]]);
  const r = applyAnswers([prov], kjv, [{ ...d, wording: "first state" }], "Raymond");
  expect(r.errors).toEqual([]);
  expect(r.verses[0]!.text).toBe(PROV.replace("estate", "state"));
  expect(r.verses[0]!.changes.map((c) => [c.kjv, c.update, c.reason])).toEqual([["unto", "to", "r"], ["first estate", "first state", "Decided by Raymond."]]);
  expect(applyAnswers([prov], kjv, [{ ...d, wording: null }], "R").verses[0]!.text).toBe(PROV);
  expect(applyAnswers([prov], kjv, [{ verse_id: "JUD.1.7", kjv: "x", wording: "y" }], "R").errors).toEqual(["JUD.1.7 is not in this passage"]);
  expect(applyAnswers([draft("first position")], kjv, [{ ...d, wording: "first state" }], "R").errors[0]).toContain("not in the provisional text");
});

test("choices: one per distinct wording, with who backs it, objections, and short reviewer alternatives", () => {
  const drafts: Drafted[] = [
    { id: "m", author: "mechanical", verse: prov },
    { id: "a", author: "translator-cadence", verse: draft("first position") },
    { id: "b", author: "translator-clarity", verse: draft("First position") },
  ];
  const comments: Comment[] = [
    { reviewer: "reviewer-meaning-auditor", candidate: "a", change_id: "c1", verdict: "alternative", alternative_text: "first state" },
    { reviewer: "reviewer-meaning-auditor", candidate: "b", change_id: "c1", verdict: "disagree", reason: "too modern", alternative_text: "their original rank and place among the heavenly host" },
  ];
  const cs = choicesFor(d, KJV, prov, drafts, comments, "m");
  expect(cs.map((c) => [c.wording, c.from, c.recommended])).toEqual([[null, [], true], ["first position", ["cadence", "clarity"], false], ["first state", ["auditor"], false]]);
  expect(cs[1]!.objections).toEqual([{ reviewer: "auditor", note: "too modern" }]);
  expect(cs[2]!.parts).toEqual(["And the angels which kept not their ", "first state", PROV.slice(PROV.indexOf(", but"))]);
  expect(chosenIndex(cs, undefined, d)).toBe(-1);
  expect(chosenIndex(cs, prov, d)).toBe(0);
  expect(chosenIndex(cs, draft("first state"), d)).toBe(2);
  expect(chosenIndex(cs, draft("former place"), d)).toBe(3);
  expect(cs[3]!.parts[1]).toBe("former place");
});

test("an answer may change an escalate-only term: it is the human the flag asks", () => {
  const kjv = new Map([[d.verse_id, KJV]]);
  const c = applyAnswers([prov], kjv, [{ ...d, wording: "first state" }], "R").verses[0]!.changes[1]!;
  expect(c.source).toBe("human");
  expect(askedAbout({ uncertain: false, source: c.source })).toBe(true);
  expect(askedAbout({ uncertain: true })).toBe(true);
  expect(askedAbout({ uncertain: false })).toBe(false);
});
