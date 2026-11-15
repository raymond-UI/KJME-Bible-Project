import { expect, test } from "bun:test";
import { judgeAnswers, judgeHeldPick, judgeReady, judgeRulings, judgeSummary, piled } from "./judged";
import { draftRulings } from "./components/Proposals";
import type { GlossaryProposal, PassageDecision, Question, WordQuestion } from "./types";

const verse = (id: string, kjv: string) => ({ verse: id, ref: id, batch: "GEN.30.b06", kjv, question: "donkey?", status: "open", parts: ["", kjv, ""] as [string, string, string] });
const word = (o: Partial<WordQuestion> = {}): WordQuestion => ({
  id: "Q-ass", key: "ass", status: "open", forms: ["asses", "ass"], escalations: [], answer: null,
  verses: [verse("GEN.30.43", "asses"), verse("GEN.44.13", "ass")], ...o,
});
const judged = <A>(answer: A, pile: "confirm" | "look" | "review" = "look") => ({ answer, reason: "r", rule: null, confidence: 0.9, pile });

const q: Question = { verse: "GEN.1.20", ref: "1:20", kjv: "fowl", chosen: -1, choices: [
  { kjv: "fowl", wording: null, from: [], recommended: true, objections: [], parts: ["", "fowl", ""] },
  { kjv: "fowl", wording: "birds", from: [], recommended: false, objections: [], parts: ["", "birds", ""] },
] };
const dec = (o: Partial<PassageDecision> = {}): PassageDecision => ({
  batch: "GEN.1.b06", status: "open", resolved_by: null, resolution: null, passage: "Genesis 1:20", focus: "1:20", verses: ["GEN.1.20"], focus_verses: ["GEN.1.20"],
  question: "", context: "", why: "", rerun: "", technical: "", trigger: "", questions: [q], settled: [], ...o,
});

test("a judged word answer becomes the harness's answers, and reads as one line", () => {
  const w = word({ judge: judged([{ verse_id: "GEN.30.43", kjv: "asses", wording: "donkeys" }, { verse_id: "GEN.44.13", kjv: "ass", wording: "donkey" }]) });
  expect(judgeAnswers({ key: "w|Q-ass", w })).toEqual([{ verse_id: "GEN.30.43", kjv: "asses", wording: "donkeys" }, { verse_id: "GEN.44.13", kjv: "ass", wording: "donkey" }]);
  expect(judgeSummary({ key: "w|Q-ass", w })).toBe("“asses” → “donkeys” (30:43); “ass” → “donkey” (44:13)");
  expect(judgeSummary({ key: "w|Q-ass", w: word({ judge: judged([{ verse_id: "GEN.30.43", kjv: "asses", wording: null }, { verse_id: "GEN.44.13", kjv: "ass", wording: null }]) }) })).toBe("Keep everywhere");
});

test("a judged word answer that misses a verse saves nothing", () => {
  expect(judgeAnswers({ key: "w|Q-ass", w: word({ judge: judged([{ verse_id: "GEN.30.43", kjv: "asses", wording: null }]) }) })).toBeNull();
  expect(judgeAnswers({ key: "w|Q-ass", w: word() })).toBeNull();
});

test("a judged held pick finds its choice by wording, else is the judge's own wording", () => {
  const d = (choice: number | null, wording: string | null) => dec({ judge: judged([{ verse_id: "GEN.1.20", kjv: "fowl", choice, wording }]) });
  expect(judgeHeldPick(d(1, "birds"), q)).toEqual({ i: 1 });
  // A re-export that reorders the choices cannot point the judge's pick at other words.
  expect(judgeHeldPick(d(0, "birds"), q)).toEqual({ i: 1 });
  expect(judgeHeldPick(d(null, "flying creatures"), q)).toEqual({ other: "flying creatures" });
  expect(judgeAnswers({ key: "d|GEN.1.b06", d: d(1, "birds") })).toEqual([{ verse_id: "GEN.1.20", kjv: "fowl", wording: "birds" }]);
});

test("open cards sort by the judge's pile, then the unjudged, then the decided", () => {
  const piles = piled(
    [{ key: "d|a", d: dec({ judge: judged([], "review") }) }, { key: "d|b", d: dec({ status: "resolved" }) }],
    [{ key: "w|a", w: word({ judge: judged([], "confirm") }) }, { key: "w|b", w: word() }],
  );
  expect(piles.map((p) => [p.pile, p.calls.map((c) => c.key)])).toEqual([["confirm", ["w|a"]], ["review", ["d|a"]], ["unjudged", ["w|b"]], ["done", ["d|b"]]]);
});

const prop = (answer: any, pile: "confirm" | "look" | "review" = "confirm"): GlossaryProposal => ({
  id: "G-unto", kjv_form: "unto", existing: [],
  entries: [{ id: "g-unto-besides", sense: "in addition", update: "besides", examples: [] }, { id: "g-unto-for", sense: "as", update: "for", examples: [] }],
  judge: answer && judged(answer, pile),
});

test("the judge's glossary rulings are usable only when it rules on every entry, and a narrowing says where", () => {
  const g = prop([{ id: "g-unto-besides", verdict: "narrow", applies_when: " with wives " }, { id: "g-unto-for", verdict: "reject" }]);
  expect(judgeRulings(g)).toEqual([{ id: "g-unto-besides", verdict: "narrow", applies_when: "with wives" }, { id: "g-unto-for", verdict: "reject" }]);
  expect(judgeSummary({ key: "g|G-unto", g })).toBe("Narrow “unto” → “besides”: with wives; Reject “unto” → “for”");
  expect(judgeReady({ key: "g|G-unto", g: prop([{ id: "g-unto-besides", verdict: "approve" }, { id: "g-unto-for", verdict: "review" }]) })).toBe(false);
  expect(judgeRulings(prop([{ id: "g-unto-besides", verdict: "narrow" }, { id: "g-unto-for", verdict: "approve" }]))).toBeNull();
  expect(piled([], [], [{ key: "g|G-unto", g }]).map((p) => p.pile)).toEqual(["confirm"]);
});

test("a person's glossary draft saves only when every entry is ruled", () => {
  const g = prop(null);
  expect(draftRulings(g, { "g-unto-besides": { verdict: "approve", when: "x" } })).toBeNull();
  expect(draftRulings(g, { "g-unto-besides": { verdict: "approve", when: "x" }, "g-unto-for": { verdict: "narrow", when: " " } })).toBeNull();
  expect(draftRulings(g, { "g-unto-besides": { verdict: "approve", when: "x" }, "g-unto-for": { verdict: "reject", when: "" } }))
    .toEqual([{ id: "g-unto-besides", verdict: "approve" }, { id: "g-unto-for", verdict: "reject" }]);
});
