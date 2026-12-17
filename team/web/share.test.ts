import { expect, test } from "bun:test";
import type { CardView, SpotView } from "./logic";
import { sentCheck } from "./share";

const spot = (kjv: string, labels: string[], ref = "1:4"): SpotView => ({
  key: `RUT.${ref.replace(":", ".")}|${kjv}`, ref, kjv, parts: ["And they ", kjv, " of the women of Moab"],
  options: labels.map((l) => ({ wording: l === kjv ? null : l, label: l, parts: ["And they ", l, " of the women of Moab"] })),
});
const wives = spot("took them wives", ["took them wives", "took wives"]);
const view = (...spots: SpotView[]): CardView => ({ title: "Ruth 1:1–5", question: "?", spots });

test("a sent check can be shared as a question, with no sign of the answer", () => {
  const [s, ...rest] = sentCheck(view(wives), [{ own: "took wives for themselves" }], "open", "Ruth").subjects;
  expect(rest).toEqual([]);
  expect(s!.shares.map((x) => x.label)).toEqual(["Question"]);
  expect(s!.shares[0]!.message).toBe("Which reads better in Ruth 1:4, A or B? https://kjmebible.com");
  expect(s!.shares[0]!.picture).toMatchObject({ ask: "Which reads better?", options: ["took them wives", "took wives"], foot: "Reply A or B" });
  expect(JSON.stringify(s)).not.toContain("for themselves");
});

test("their own pick can be shared once the check is finished, unless they weren't sure", () => {
  const own = sentCheck(view(wives), [{ own: "took wives for themselves" }], "decided", "Ruth").subjects[0]!.shares[1]!;
  expect(own.picture.words).toEqual([{ t: "took them wives", as: "old" }, { t: " " }, { t: "took wives for themselves", as: "new" }]);
  const kept = sentCheck(view(wives), [{ w: null }], "decided", "Ruth").subjects[0]!.shares[1]!;
  expect(kept.picture).toMatchObject({ words: [{ t: "took them wives", as: "mark" }], foot: "I'd keep this. Would you?" });
  expect(sentCheck(view(wives), [{ unsure: true }], "decided", "Ruth").subjects[0]!.shares).toHaveLength(1);
});

test("with nothing to choose between, it asks for a wording", () => {
  const q = sentCheck(view(spot("and left", ["and left"], "2:14")), [{ w: null }], "open", "Ruth").subjects[0]!.shares[0]!;
  expect(q.picture.options).toBeUndefined();
  expect(q.message).toBe("How would you say “and left” in Ruth 2:14 today? https://kjmebible.com");
});

test("three wordings are lettered A, B or C", () => {
  const q = sentCheck(view(spot("evil", ["evil", "disaster", "calamity"])), [undefined], "open", "Lamentations").subjects[0]!.shares[0]!;
  expect(q.picture).toMatchObject({ ask: "Which reads best?", foot: "Reply A, B or C" });
});

test("a wording offered twice is listed once", () => {
  const q = sentCheck(view(spot("college", ["college", "in the college", "in the college"])), [undefined], "open", "2 Chronicles").subjects[0]!.shares[0]!;
  expect(q.picture.options).toEqual(["college", "in the college"]);
});

test("the title is the verse, or the passage when the words are in several; a book isn't named twice", () => {
  expect(sentCheck(view(wives, spot("and left", ["and left"])), [], "open", "Ruth").title).toBe("Ruth 1:4");
  expect(sentCheck(view(wives, spot("and left", ["and left"], "2:14")), [], "open", "Ruth").title).toBe("Ruth 1:1–5");
  expect(sentCheck(view(spot("would", ["would"], "Daniel 5:19")), [], "open", "Daniel").title).toBe("Daniel 5:19");
});
