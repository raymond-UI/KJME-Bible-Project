import { expect, test } from "bun:test";
import { judgeAnswers, judgeDrift, judgeHeldPick, judgeReady, judgeRulings, judgeSummary, piled } from "./judged";
import { draftRulings, readable } from "./components/Proposals";
import { draftDrift, readings } from "./components/Drift";
import type { DriftGroup, GlossaryProposal, PassageDecision, Question, WordQuestion } from "./types";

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

test("the judge's summary says when it ruled on only some of a form's entries, or on none of them", () => {
  expect(judgeSummary({ key: "g|G-unto", g: prop([{ id: "g-unto-besides", verdict: "approve" }]) })).toBe("Ruled on 1 of 2; rule the rest yourself");
  expect(judgeSummary({ key: "g|G-unto", g: prop([{ id: "g-unto-keep", verdict: "approve" }]) })).toBe("Did not rule on these entries");
});

test("glossary ids in an entry's text read as the words they stand for", () => {
  const g = { ...prop(null), existing: [{ id: "g-unto-keep", sense: "to", update: "KEEP", status: "ratified" }] };
  expect(readable("not when plain (g-unto-keep); or as g-unto-for; g-unto-x", g)).toBe("not when plain (“unto” kept); or as “unto” → “for”; g-unto-x");
});

test("a person's glossary draft saves only when every entry is ruled", () => {
  const g = prop(null);
  expect(draftRulings(g, { "g-unto-besides": { verdict: "approve", when: "x" } })).toBeNull();
  expect(draftRulings(g, { "g-unto-besides": { verdict: "approve", when: "x" }, "g-unto-for": { verdict: "narrow", when: " " } })).toBeNull();
  expect(draftRulings(g, { "g-unto-besides": { verdict: "approve", when: "x" }, "g-unto-for": { verdict: "reject", when: "" } }))
    .toEqual([{ id: "g-unto-besides", verdict: "approve" }, { id: "g-unto-for", verdict: "reject" }]);
});

const dv = (id: string, now: string) => ({ id, ref: `Genesis ${id}`, kjv: "said unto them", parts: ["said ", now, " them"] as [string, string, string] });
const drift = (o: Partial<DriftGroup> = {}): DriftGroup => ({
  id: "G-GEN-unto", kjv_form: "unto", total: 9, status: "open", patched: {}, ruling: null,
  verses: [dv("1:9", "to"), dv("24:3", "for"), dv("26:1", "to")], ...o,
});

test("the judge's drift answer is usable only when it words every verse, and says what would change", () => {
  const f = drift({ judge: judged({ verdict: "drift", changes: ["24:3"], verses: [{ verse_id: "1:9", wording: "to" }, { verse_id: "24:3", wording: "to" }, { verse_id: "26:1", wording: "To" }] }) });
  expect(judgeSummary({ key: "f|G-GEN-unto", f })).toBe("“to” in 24:3");
  expect(judgeReady({ key: "f|G-GEN-unto", f: drift({ judge: judged({ verdict: "drift", changes: [], verses: [{ verse_id: "1:9", wording: "to" }] }) }) })).toBe(false);
  const right = drift({ judge: judged({ verdict: "right", changes: [], verses: ["1:9", "24:3", "26:1"].map((id, i) => ({ verse_id: id, wording: i === 1 ? "for" : "to" })) }) });
  expect(judgeSummary({ key: "f|G-GEN-unto", f: right })).toBe("Leave every verse as it reads");
  expect(judgeDrift(right)).toHaveLength(3);
  expect(piled([], [], [], [{ key: "f|a", f }, { key: "f|b", f: drift({ status: "resolved" }) }]).map((p) => p.pile)).toEqual(["look", "done"]);
});

test("a person's drift draft reads each verse as it stands unless changed, and the KJV form keeps it", () => {
  const f = drift();
  expect(readings(f)).toEqual(["to", "for"]);
  expect(draftDrift(f, { "24:3": "Unto " })).toEqual([{ verse_id: "1:9", wording: "to" }, { verse_id: "24:3", wording: null }, { verse_id: "26:1", wording: "to" }]);
  expect(draftDrift(f, { "26:1": " " })).toBeNull();
});
