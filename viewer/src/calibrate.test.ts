import { expect, test } from "bun:test";
import { agrees, callLabel, cardKey, drawSample, normAnswers, normDrift, report, type Calib } from "./calibrate";
import type { Call } from "./judged";
import type { DriftGroup, Pile, WordQuestion } from "./types";

const judged = <A>(answer: A, pile: Pile) => ({ answer, reason: "r", rule: null, confidence: 0.9, pile });
const verse = { verse: "GEN.30.43", ref: "Genesis 30:43", batch: "GEN.30.b06", kjv: "asses", question: "", status: "open", parts: ["", "asses", ""] as [string, string, string] };
const word = (id: string, pile: Pile, wording: string | null = "donkeys"): Call => ({
  key: "w|" + id, w: { id, key: id, status: "open", forms: ["asses"], escalations: [], answer: null, verses: [verse],
    judge: judged([{ verse_id: "GEN.30.43", kjv: "asses", wording }], pile) } as WordQuestion,
});

// A fixed "random" so the draw is the same every run.
const seq = () => { let i = 0; return () => ((i++ * 0.37) % 1); };

test("the sample fills each pile's quota, tops up from the others, and keeps the judge's answer as drawn", () => {
  const open = [...Array.from({ length: 12 }, (_, i) => word("c" + i, "confirm")), word("l0", "look"), ...Array.from({ length: 9 }, (_, i) => word("r" + i, "review"))];
  const c = drawSample("run", open, callLabel, seq(), 0);
  const piles = c.keys.map((k) => c.judge[k]!.pile);
  expect(c.keys).toHaveLength(20);
  expect(new Set(c.keys).size).toBe(20);
  expect(piles.filter((p) => p === "confirm").length).toBeGreaterThanOrEqual(10);
  expect(piles.filter((p) => p === "look")).toHaveLength(1);
  expect(c.judge[c.keys[0]!]!.norm).toEqual({ "GEN.30.43|asses": "donkeys" });
  // A card the judge did not answer in full is not drawn.
  expect(drawSample("run", [{ key: "w|x", w: { ...(word("x", "confirm") as any).w, judge: null } }], callLabel).keys).toEqual([]);
});

test("agreement is verse by verse, ignoring case, and keeping the word reads as the word", () => {
  expect(agrees(normAnswers([{ verse_id: "A", kjv: "ass", wording: "Donkey" }]), normAnswers([{ verse_id: "A", kjv: "ass", wording: "donkey " }]))).toBe(true);
  expect(agrees(normAnswers([{ verse_id: "A", kjv: "ass", wording: null }]), normAnswers([{ verse_id: "A", kjv: "ass", wording: "ass" }]))).toBe(true);
  const f = { kjv_form: "unto" } as DriftGroup;
  expect(agrees(normDrift(f, [{ verse_id: "A", wording: null }]), normDrift(f, [{ verse_id: "A", wording: "to" }]))).toBe(false);
  expect(cardKey("GEN.1.b06")).toBe("d|GEN.1.b06");
  expect(cardKey("w|Q-ass")).toBe("w|Q-ass");
});

test("the report counts agreement by pile, the median time a card took, and names each difference", () => {
  const j = (pile: Pile, w: string) => ({ norm: { v: w }, pile, summary: `“${w}”`, label: "L" + w });
  const c: Calib = {
    run: "run", keys: ["a", "b", "c", "d"], started: 0,
    judge: { a: j("confirm", "x"), b: j("confirm", "y"), c: j("review", "z"), d: j("look", "w") },
    mine: { a: { norm: { v: "x" }, at: 30_000 }, b: { norm: { v: "n" }, at: 40_000 }, c: { norm: { v: "z" }, at: 100_000 } },
  };
  const r = report(c);
  expect([r.done, r.total, r.agreed, r.secs]).toEqual([3, 4, 2, 30]);
  expect(r.byPile).toEqual([{ pile: "confirm", done: 2, agreed: 1 }, { pile: "review", done: 1, agreed: 1 }]);
  expect(r.differ).toEqual([{ key: "b", label: "Ly", summary: "“y”" }]);
});
