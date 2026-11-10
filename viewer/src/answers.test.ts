import { describe, expect, test } from "bun:test";
import { buildModel } from "./model";
import { answered, answerFor, answersFor, decisionLine, defaultPick, partsFor, pickOf, type Answers } from "./answers";
import { openJude } from "./test-data";

const decs = buildModel(openJude()).decs;
const x = decs.find((y) => y.d.questions.some((q) => q.kjv === "first estate"))!, d = x.d, q = d.questions[0]!;
const idx = (w: string | null) => q.choices.findIndex((c) => c.wording === w);

describe("answers", () => {
  test("the recommendation is picked until the reader picks", () => {
    expect(defaultPick(q)).toEqual({ i: q.choices.findIndex((c) => c.recommended) });
    expect(pickOf({}, d, 0)).toEqual(defaultPick(q));
    expect(pickOf({ [d.batch]: { 0: { i: 2 } } }, d, 0)).toEqual({ i: 2 });
    expect(pickOf({}, { ...d, questions: [{ ...q, chosen: 1 }] }, 0)).toEqual({ i: 1 });
  });

  test("the verse reads with the pick, typed wording included", () => {
    expect(partsFor(q, { i: idx("first state") })[1]).toBe("first state");
    expect(partsFor(q, { other: " original rank " })).toEqual([q.choices[idx(null)]!.parts[0], "original rank", q.choices[idx(null)]!.parts[2]]);
    expect(partsFor(q, { other: "" })[1]).toBe("first estate");
  });

  test("picks become the harness's answers; empty typed wording blocks saving", () => {
    expect(answerFor(q, { i: idx(null) })).toEqual({ verse_id: "JUD.1.6", kjv: "first estate", wording: null });
    expect(answerFor(q, { i: idx("first state") })).toMatchObject({ verse_id: "JUD.1.6", kjv: "first estate", wording: "first state" });
    expect(answerFor(q, { other: "First Estate" })!.wording).toBeNull();
    expect(answerFor(q, { other: "  " })).toBeNull();
    expect(answersFor(d, {})).toHaveLength(1);
    expect(answersFor(d, { [d.batch]: { 0: { other: "" } } })).toBeNull();
  });

  test("only open passages with picks count as answered, and they copy as one line", () => {
    const a: Answers = { [d.batch]: { 0: { i: idx(null) } } };
    expect(answered(decs, {})).toEqual([]);
    expect(answered(decs, a)).toEqual([x]);
    expect(answered([{ ...x, d: { ...d, status: "resolved" } }], a)).toEqual([]);
    expect(decisionLine(d, a)).toBe(`- ${d.passage}: 1:6 keep "first estate"`);
    expect(decisionLine(d, { [d.batch]: { 0: { other: "" } } })).toBe(`- ${d.passage}: 1:6 first estate: not answered`);
  });
});
