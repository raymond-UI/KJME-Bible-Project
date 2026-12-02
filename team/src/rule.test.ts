import { expect, test } from "bun:test";
import { cardStatus, decide, norm, sampled, wordingOf, type Vote } from "./rule";

const v = (name: string, w: string | null): Vote => ({ name, value: { w } });
const unsure = (name: string): Vote => ({ name, value: { unsure: true } });

test("one helper matching the judge decides it", () => {
  expect(decide("grow feeble", [v("Grace", "grow feeble")])).toEqual({ status: "decided", wording: "grow feeble", by: ["Grace"], judge: true });
  expect(decide(null, [v("Grace", null)])).toMatchObject({ status: "decided", wording: null });
});

test("the judge alone never decides", () => {
  expect(decide("grow feeble", []).status).toBe("open");
});

test("a disagreement asks a second helper, and two of three wins", () => {
  expect(decide("grow feeble", [v("Grace", null)]).status).toBe("open");
  expect(decide("grow feeble", [v("Grace", null), v("Tom", null)])).toEqual({ status: "decided", wording: null, by: ["Grace", "Tom"], judge: false });
  expect(decide("grow feeble", [v("Grace", null), v("Tom", "grow feeble")])).toMatchObject({ wording: "grow feeble", by: ["Tom"], judge: true });
});

test("still split after three helpers goes to Raymond", () => {
  expect(decide("a", [v("1", "b"), v("2", "c")]).status).toBe("open");
  expect(decide("a", [v("1", "b"), v("2", "c"), v("3", "d")]).status).toBe("hard");
  expect(decide("a", [v("1", "b"), v("2", "c"), v("3", "a")])).toMatchObject({ status: "decided", wording: "a" });
  expect(decide("a", [v("1", "b"), v("2", "c"), v("3", "b")])).toMatchObject({ status: "decided", wording: "b" });
});

test("Not sure counts as no vote: Raymond gets a spot after three real answers or five people", () => {
  expect(decide("a", [unsure("1")]).status).toBe("open");
  expect(decide("a", [unsure("1"), v("2", "a")])).toMatchObject({ status: "decided", by: ["2"] });
  expect(decide("a", [unsure("1"), unsure("2"), unsure("3")]).status).toBe("open");
  expect(decide("a", [unsure("1"), unsure("2"), unsure("3"), unsure("4")]).status).toBe("open");
  expect(decide("a", [unsure("1"), unsure("2"), unsure("3"), unsure("4"), unsure("5")]).status).toBe("hard");
  expect(decide("a", [v("1", "b"), unsure("2"), v("3", "c"), v("4", "d")]).status).toBe("hard");
  expect(decide("a", [v("1", "b"), unsure("2"), v("3", "c")]).status).toBe("open");
});

test("with no judge answer two helpers must agree", () => {
  expect(decide(undefined, [v("1", "x")]).status).toBe("open");
  expect(decide(undefined, [v("1", "x"), v("2", "X ")])).toMatchObject({ status: "decided", wording: "x", by: ["1", "2"], judge: false });
});

test("a typed wording needs a second helper to type it too", () => {
  expect(decide("grow feeble", [v("1", "become weak")]).status).toBe("open");
  expect(decide("grow feeble", [v("1", "become weak"), v("2", "Become weak.")])).toMatchObject({ status: "decided", wording: "become weak" });
});

test("a spot decided early stays decided when later helpers on the card disagree", () => {
  // Spot 1 of a card was decided by the judge and helper 1; helpers 2 and 3 came for spot 2 and answered it too.
  expect(decide("a", [v("1", "a"), v("2", "b"), v("3", "b")])).toMatchObject({ status: "decided", wording: "a", by: ["1"] });
});

test("the wording saved is the listed one when a helper typed it differently", () => {
  expect(decide(undefined, [v("1", "Grow feeble"), v("2", "grow feeble")], [null, "grow feeble"])).toMatchObject({ wording: "grow feeble" });
  expect(decide(undefined, [v("1", "Grow feeble"), v("2", "grow feeble")])).toMatchObject({ wording: "Grow feeble" });
});

test("wordings compare without case, spacing or edge punctuation", () => {
  expect(norm("Grow  feeble.")).toBe(norm("grow feeble"));
  expect(norm(null)).not.toBe(norm("keep"));
  expect(wordingOf(" wax  feeble ", "wax feeble")).toBeNull();
  expect(wordingOf("   ", "wax feeble")).toBeUndefined();
  expect(wordingOf("grow feeble", "wax feeble")).toBe("grow feeble");
  expect(wordingOf("grow feeble.", "wax feeble")).toBe("grow feeble");
  expect(wordingOf("said:", "saith:")).toBe("said:");
});

test("a card is open while any spot is, hard if any spot is", () => {
  const d = decide("a", [v("1", "a")]), o = decide("a", []), h = decide("a", [v("1", "b"), v("2", "c"), v("3", "d")]);
  expect(cardStatus([d, o])).toBe("open");
  expect(cardStatus([d, h])).toBe("hard");
  expect(cardStatus([d, d])).toBe("decided");
  expect(cardStatus([])).toBe("open");
});

test("about one card in five is sampled, the same every time", () => {
  const ids = Array.from({ length: 2000 }, (_, i) => `W:Q-${i}`), n = ids.filter((id) => sampled(id)).length;
  expect(n).toBeGreaterThan(330); expect(n).toBeLessThan(470);
  expect(ids.map((id) => sampled(id))).toEqual(ids.map((id) => sampled(id)));
});
