import { expect, test } from "bun:test";
import { acceptedEscalation, AUDITOR, concernNotes, auditorClear, debateReasons, dedupePool, eligibleIds, marked, otherReview, relabel, SCORER, type Review } from "./pipeline.js";
import type { Candidate, CheckReport } from "./checks.js";

const pass = { G1: "pass", G2: "pass", G3: "pass", G4: "pass", G5: "pass" };
const scores = (n: number) => ({ S1: n, S2: n, S3: n, S4: n });
const review = (reviewer: string, ranking: string[], cands: { label: string; gates?: object; s?: number }[]): Review => ({
  id: reviewer, reviewer, round: 1, labelToId: { A: "c1", B: "c2", M: "mech" },
  raw: { ranking, candidates: cands.map((c) => ({ label: c.label, gates: c.gates ?? pass, scores: scores(c.s ?? 3) })) },
});

test("the auditor rests when it passed every gate on its own top and the scorer's", () => {
  const s = review("s", ["A", "B"], [{ label: "A", s: 5 }, { label: "B", s: 3 }]);
  expect(auditorClear(s, review("a", ["B", "A"], [{ label: "A" }, { label: "B" }]))).toBe(true);
});

test("the auditor reconsiders when it failed a gate on the scorer's leader", () => {
  const s = review("s", ["A", "B"], [{ label: "A", s: 5 }, { label: "B", s: 3 }]);
  expect(auditorClear(s, review("a", ["B", "A"], [{ label: "A", gates: { ...pass, G1: "fail" } }, { label: "B" }]))).toBe(false);
});

test("the auditor reconsiders when the scorer passed nothing", () => {
  const s = review("s", ["A"], [{ label: "A", gates: { ...pass, G2: "fail" } }]);
  expect(auditorClear(s, review("a", ["A"], [{ label: "A" }]))).toBe(false);
});

test("in debate each reviewer is shown the other's review, in its own labels", () => {
  const s = review("s", ["A", "B"], [{ label: "A", s: 5 }, { label: "B", s: 3 }]);
  const a: Review = { ...review(AUDITOR, ["B", "A"], [{ label: "A" }, { label: "B" }]), labelToId: { A: "c2", B: "c1", M: "mech" } };
  expect(otherReview(SCORER, s, a)).toBe(a);
  expect(otherReview(AUDITOR, s, a)).toBe(s);
  expect(relabel(otherReview(SCORER, s, a), { c1: "A", c2: "B", mech: "M" }).candidates.map((c: any) => c.label).sort()).toEqual(["A", "B"]);
  // The scorer's ranking carries over; the auditor's list is in no order, so it is not passed on as a ranking.
  expect(relabel(otherReview(AUDITOR, s, a), { c1: "B", c2: "A", mech: "M" }).ranking).toEqual(["B", "A"]);
  expect(relabel(otherReview(SCORER, s, a), { c1: "A", c2: "B", mech: "M" }).ranking).toEqual([]);
});

const auditor = (cands: { label: string; gates?: object }[]): Review => ({ ...review(AUDITOR, [], cands), reviewer: AUDITOR });
const scorer = (cands: { label: string; gates?: object; s?: number }[]): Review => ({ ...review(SCORER, [], cands), reviewer: SCORER });

test("the auditor reconsiders when the scorer failed on meaning a candidate the auditor passed (A2-C3)", () => {
  const s = scorer([{ label: "A", s: 5 }, { label: "B", gates: { ...pass, G1: "fail" } }]);
  expect(auditorClear(s, auditor([{ label: "A" }, { label: "B" }]))).toBe(false);
  expect(auditorClear(s, auditor([{ label: "A" }, { label: "B", gates: { ...pass, G1: "fail" } }]))).toBe(true);
});

const cand = (id: string, text: string, passed = true) => ({
  c: { id, batch_id: "b", author: id, attempt: 1, verses: [{ id: "RUT.1.1", text, pronoun_marks: [], italics: [], changes: [] }], glossary_proposals: [], notes: "" } as Candidate,
  r: { candidate_id: id, passed, results: [], metrics: {} } as unknown as CheckReport,
});

test("identical texts are reviewed once, and the mechanical draft joins only if it passed and is new (A2-W1, A2-W4)", () => {
  const [a, b, c] = [cand("b.cadence", "x"), cand("b.clarity", "x"), cand("b.minimalist", "y")];
  expect(dedupePool([a, b, c], cand("b.mechanical", "z"))).toEqual({ pool: [a, c, expect.objectContaining({ c: expect.objectContaining({ id: "b.mechanical" }) })], same: { "b.cadence": ["b.clarity"] } });
  expect(dedupePool([a, c], cand("b.mechanical", "z", false)).pool).toEqual([a, c]);
  expect(dedupePool([a, c], cand("b.mechanical", "y"))).toEqual({ pool: [a, c], same: { "b.minimalist": ["b.mechanical"] } });
});

test("debate triggers ignore the mechanical draft and the auditor's list order (A2-W2)", () => {
  const s = scorer([{ label: "A", s: 5 }, { label: "B", s: 2 }, { label: "M", gates: { ...pass, G1: "fail" } }]);
  const a = auditor([{ label: "B" }, { label: "A" }, { label: "M" }]);
  expect(debateReasons(s, a, "mech", 0.05)).toEqual([]);
  expect(debateReasons(s, auditor([{ label: "A", gates: { ...pass, G5: "fail" } }, { label: "B" }]), "mech", 0.05)).toEqual(["gate_G5_c1"]);
  expect(debateReasons(scorer([{ label: "A", s: 4 }, { label: "B", s: 4 }]), a, "mech", 0.05)).toEqual(["close_scores"]);
});

test("only the auditor vetoes on meaning; an unjudged candidate is not eligible (A2-C3, A1-11, A2-W3)", () => {
  const f = (reviewer: string, c: Record<string, object>) => ({ reviewer, candidates: Object.fromEntries(Object.entries(c).map(([k, g]) => [k, { gates: { ...pass, ...g } }])) });
  const finals = [
    f(SCORER, { c1: { G1: "fail" }, c2: {}, c3: { G2: "fail" }, c4: { G5: "fail" } }),
    f(AUDITOR, { c1: {}, c2: { G5: "fail" }, c3: {}, c4: {} }),
  ];
  expect(eligibleIds(["c1", "c2", "c3", "c4", "c5"], finals)).toEqual({ eligible: ["c1", "c4"], unjudged: ["c5"] });
});

test("low confidence and uncertain changes send an accepted text to a person; a doubt alone does not", () => {
  const verses = [{ id: "RUT.1.6", text: "the LORD had visited his people", changes: [] }] as unknown as Candidate["verses"];
  expect(acceptedEscalation({ confidence: 0.9 }, 0.7, verses)).toBeNull();
  expect(acceptedEscalation({ confidence: 0.5 }, 0.7, verses)!.trigger).toBe("low_confidence");
  const unsure = [{ ...verses[0]!, changes: [{ uncertain: true, kjv: { text: "people" }, update: { text: "folk" } }] }] as unknown as Candidate["verses"];
  expect(acceptedEscalation({ confidence: 0.9 }, 0.7, unsure)!.trigger).toBe("uncertain_sense");
});

test("only a reviewer's objections or failed-gate notes can back a doubt", () => {
  const passing = { gates: { G1: "pass" }, gate_notes: ["'kindred' keeps the KJV meaning, so no G1 failure"], change_comments: [{ verdict: "agree", reason: "kindred is fine" }] };
  expect(concernNotes(passing)).toEqual([]);
  const failing = { gates: { G1: "fail" }, gate_notes: ["'kindred' misleads"], change_comments: [{ verdict: "alternative", reason: "clearer", alternative_text: "relatives" }] };
  expect(concernNotes(failing)).toEqual(["'kindred' misleads", "clearer relatives"]);
});

test("a save confirmed in bulk marks its escalation, and a later save drops an old mark", () => {
  const esc = { id: "E1", batch_id: "GEN.1.b01", status: "open" };
  expect(marked(esc, true)).toEqual({ ...esc, bulk: true });
  expect(marked({ ...esc, bulk: true }, false)).toEqual(esc);
});
