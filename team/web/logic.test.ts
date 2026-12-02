import { expect, test } from "bun:test";
import { answersOf, hardChoices, keepTyped, practiceRows, progressRows, ruling, shown, shuffled, verses, draftOf, failMessage, shuffleSpots, emptyPicks, type SpotView } from "./logic";

const verse = "Thus says the LORD; in the cities of the vale, and of him that telleth them.";
const spot = (kjv: string, opts: string[] = [], v = "JER.33.13", text = verse): SpotView => {
  const at = text.indexOf(kjv);
  const parts = (w: string): [string, string, string] => [text.slice(0, at), w, text.slice(at + kjv.length)];
  return { key: `${v}|${kjv}`, ref: "33:13", kjv, parts: parts(kjv), options: [{ wording: null, label: kjv, parts: parts(kjv) }, ...opts.map((o) => ({ wording: o, label: o, parts: parts(o) }))] };
};
const vale = spot("vale", ["Valley"]), telleth = spot("telleth", ["counts"]);

test("spots in one verse share it, marked in place and in reading order", () => {
  const [v, ...rest] = verses([telleth, vale]);
  expect(rest).toEqual([]);
  expect(v!.spots).toEqual([1, 0]);
  expect(v!.runs.map((r) => r.text).join("")).toBe(verse);
  expect(v!.runs.filter((r) => r.spot !== undefined)).toEqual([{ text: "vale", spot: 1 }, { text: "telleth", spot: 0 }]);
});

test("spots in different verses, or whose texts disagree, each get their own verse", () => {
  expect(verses([vale, spot("wax", [], "JER.6.24", "our hands wax feeble")]).map((v) => v.spots)).toEqual([[0], [1]]);
  expect(verses([vale, spot("telleth", [], "JER.33.13", "him that telleth them")]).map((v) => v.spots)).toEqual([[0], [1]]);
  // Overlapping spans can't share one copy of the verse.
  expect(verses([vale, spot("the vale", [])]).map((v) => v.spots)).toEqual([[0], [1]]);
});

test("a pick shows in the verse as the old words struck through and the new ones", () => {
  expect(shown(vale, undefined)).toEqual({ keep: "vale" });
  expect(shown(vale, { w: null })).toEqual({ keep: "vale" });
  expect(shown(vale, { w: "Valley" })).toEqual({ was: "vale", now: "Valley" });
  expect(shown(vale, { own: "  lowland " })).toEqual({ was: "vale", now: "lowland" });
  expect(shown(vale, { own: " " })).toEqual({ keep: "vale" });
  expect(shown(vale, { unsure: true })).toEqual({ keep: "vale" });
});

test("answers go only once every spot has one, with the reason on each", () => {
  expect(answersOf([vale, telleth], [{ w: "Valley" }, undefined], "")).toEqual({ missing: "Answer “telleth” too." });
  expect(answersOf([vale], [{ own: " " }], "")).toEqual({ missing: "Write your wording for “vale”." });
  expect(answersOf([vale, telleth], [{ own: " lowland " }, { unsure: true }], " plain ")).toEqual([
    { key: "JER.33.13|vale", value: { w: "lowland" }, reason: "plain" },
    { key: "JER.33.13|telleth", value: { unsure: true }, reason: "plain" },
  ]);
  expect(answersOf([vale], [{ w: null }], "")).toEqual([{ key: "JER.33.13|vale", value: { w: null } }]);
});

test("a practice answer is compared with Raymond's ruling, case and spacing aside", () => {
  const rows = practiceRows([vale, telleth], [{ key: vale.key, ruled: "Valley" }, { key: telleth.key, ruled: null }], [{ own: "valley" }, { unsure: true }]);
  expect(rows).toEqual([
    { kjv: "vale", ref: "33:13", mine: "“valley”", ruled: "“Valley”", same: true },
    { kjv: "telleth", ref: "33:13", mine: "not sure", ruled: "keep “telleth”", same: false },
  ]);
});

test("a hard card lists each wording once, with who chose it and why", () => {
  const { choices, unsure } = hardChoices(vale, "Valley", [
    { spot: vale.key, name: "Grace", value: { w: "valley" }, reason: "Plain." },
    { spot: vale.key, name: "Tom", value: { w: "lowland" }, reason: null },
    { spot: vale.key, name: "Ada", value: { unsure: true }, reason: null },
    { spot: telleth.key, name: "Ada", value: { w: null }, reason: null },
  ]);
  expect(choices).toEqual([
    { wording: null, label: "keep “vale”", by: [] },
    { wording: "Valley", label: "“Valley”", by: [{ name: "Judge", reason: null }, { name: "Grace", reason: "Plain." }] },
    { wording: "lowland", label: "“lowland”", by: [{ name: "Tom", reason: null }] },
  ]);
  expect(unsure).toEqual(["Ada"]);
});

test("progress counts saved checks as decided and lists books in working order", () => {
  expect(progressRows({ ISA: { open: 4 }, JER: { open: 2, decided: 1, applied: 3, hard: 1, closed: 9 } }, ["JER", "ISA"])).toEqual([
    { book: "JER", done: 4, open: 2, hard: 1, total: 7 },
    { book: "ISA", done: 0, open: 4, hard: 0, total: 4 },
  ]);
});

test("choosing Write my own again keeps the words typed, and a ruling keeps spots with no pick", () => {
  expect(keepTyped({ own: "" }, { own: "dale" })).toEqual({ own: "dale" });
  expect(keepTyped({ w: "Valley" }, { own: "dale" })).toEqual({ w: "Valley" });
  expect(keepTyped({ own: "" }, undefined)).toEqual({ own: "" });
  expect(ruling([vale, telleth], { [vale.key]: { own: " dale " }, [telleth.key]: { w: "counts" } })).toEqual([{ key: vale.key, w: "dale" }, { key: telleth.key, w: "counts" }]);
  expect(ruling([vale], { [vale.key]: { unsure: true } })).toEqual([{ key: vale.key, w: null }]);
  expect(ruling([vale], {})).toEqual([{ key: vale.key, w: null }]);
});

test("options come in an order fixed by the card, not always keep first", () => {
  const opts = spot("vale", ["valley", "dale", "glen"]).options;
  expect(shuffled(opts, "card-1")).toEqual(shuffled(opts, "card-1"));
  expect(shuffled(opts, "card-1").map((o) => o.label).sort()).toEqual(opts.map((o) => o.label).sort());
  const firsts = new Set(Array.from({ length: 20 }, (_, i) => shuffled(opts, `card-${i}`)[0]!.label));
  expect(firsts.size).toBeGreaterThan(1);
});

test("a saved draft comes back only if it fits the card", () => {
  expect(draftOf(JSON.stringify({ picks: [{ w: "x" }, null], reason: "r" }), 2)).toEqual({ picks: [{ w: "x" }, undefined], reason: "r" });
  expect(draftOf(JSON.stringify({ picks: [{ w: "x" }] }), 2)).toBeNull();
  expect(draftOf(null, 1)).toBeNull();
});

test("a failed request says what happened in plain words", () => {
  expect(failMessage({ type: "opaqueredirect", status: 0, ok: false }, undefined)).toContain("sign-in ran out");
  expect(failMessage({ type: "basic", status: 401, ok: false }, undefined)).toContain("sign-in ran out");
  expect(failMessage({ type: "basic", status: 400, ok: false }, "Add a name.")).toBe("Add a name.");
  expect(failMessage({ type: "basic", status: 500, ok: false }, undefined)).toBe("Something went wrong (500).");
  expect(failMessage({ type: "basic", status: 200, ok: true }, undefined)).toBeNull();
});

test("each spot's options get the card's own order", () => {
  const options = ["a", "b", "c", "d"].map((label) => ({ label }));
  const view = { spots: [{ key: "1|x", options: [...options] }] } as unknown as Parameters<typeof shuffleSpots>[0];
  expect(shuffleSpots(view, "P:1")).toBe(1);
  expect(view.spots[0].options.map((o) => o.label).sort()).toEqual(["a", "b", "c", "d"]);
  expect(emptyPicks(2)).toEqual({ picks: [undefined, undefined], reason: "" });
});
