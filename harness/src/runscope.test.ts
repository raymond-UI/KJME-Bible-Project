import { expect, test } from "bun:test";
import { bindRun, bookOfRun, manifestClash, missingRun, parseChapters, runTarget } from "./runscope.js";
import { sampleGroup } from "./consistency.js";

test("--chapters takes lists and ranges, and refuses what the book does not have (A1-10)", () => {
  expect(parseChapters("1,3", [1, 2, 3, 4])).toEqual([1, 3]);
  expect(parseChapters("2-4, 1", [1, 2, 3, 4])).toEqual([2, 3, 4, 1]);
  expect(() => parseChapters("1-3", [1, 2])).toThrow("not 3");
  expect(() => parseChapters("one", [1])).toThrow("use numbers");
  expect(() => parseChapters("3-1", [1, 2, 3])).toThrow("backwards");
  expect(() => parseChapters("1", [])).toThrow("not 1");
});

test("a run is bound to one book; its other chapters resume it (A1-8)", () => {
  const s = { run_id: "main-rut", batches: {} as Record<string, unknown> };
  bindRun(s, "RUT", false);
  expect(s).toMatchObject({ book: "RUT", mock: false });
  expect(() => bindRun(s, "JUD", false)).toThrow("run main-rut is for RUT, not JUD");
  // Runs made before the book was recorded: read it from the batch ids.
  expect(bookOfRun({ run_id: "old", batches: { "JUD.1.b01": {} } })).toBe("JUD");
  expect(() => bindRun({ run_id: "old", batches: { "JUD.1.b01": {} } }, "RUT", false)).toThrow("is for JUD");
});

test("a started run does not mix mock and real models (A1-10)", () => {
  const real = { run_id: "r", batches: { "RUT.1.b01": {} }, mock: false };
  expect(() => bindRun(real, "RUT", true)).toThrow("made with real models");
  const mock = { run_id: "m", batches: { "RUT.1.b01": {} }, mock: true };
  expect(() => bindRun(mock, "RUT", false)).toThrow("made with the mock model");
  const unstarted = { run_id: "u", batches: {}, mock: false };
  bindRun(unstarted, "RUT", true);
  expect(unstarted.mock).toBe(true);
});

test("an export or save from another run does not replace the book in the viewer (A1-8)", () => {
  const books = [{ code: "JUD", run: "main-jud-b" }];
  expect(manifestClash(books, "JUD", "main-jud-b")).toBeNull();
  expect(manifestClash(books, "RUT", "main-rut-1")).toBeNull();
  expect(manifestClash(books, "JUD", "main-jud")).toContain("from run main-jud-b, not main-jud");
});

test("a large drift group keeps every rendering in its sample (A1-9)", () => {
  const many = Array.from({ length: 20 }, (_, i) => `ROM.1.${i + 1}`);
  const m = new Map([["to", many], ["unto", ["ROM.2.1"]], ["(kept)", ["ROM.3.1", "ROM.3.2"]]]);
  const { ids, total } = sampleGroup(m);
  expect(total).toBe(23);
  expect(ids.length).toBe(12);
  expect(ids).toContain("ROM.2.1");
  expect(ids).toContain("ROM.3.1");
  expect(sampleGroup(new Map([["a", ["X.1.1", "X.1.2"]], ["b", ["X.1.2"]]]))).toEqual({ ids: ["X.1.1", "X.1.2"], total: 2 });
});

test("the run target is checked: an unknown book or no scope is an error (A1-10)", () => {
  const chaptersOf = (b: string) => (b === "RUT" ? [1, 2, 3, 4] : b === "PHP" ? [1, 2, 3, 4] : []);
  expect(runTarget({ book: "RUT", chapters: "2-3" }, undefined, chaptersOf)).toEqual({ book: "RUT", chapters: [2, 3] });
  expect(runTarget({ book: "RUT" }, { books: [] }, chaptersOf)).toEqual({ book: "RUT", chapters: [1, 2, 3, 4] });
  expect(runTarget({}, { books: ["PHP"], chapters: [1] }, chaptersOf)).toEqual({ book: "PHP", chapters: [1] });
  expect(runTarget({}, undefined, chaptersOf).book).toBe("PHP");
  expect(() => runTarget({}, { books: [] }, chaptersOf)).toThrow("Give --book");
  expect(() => runTarget({ book: "XYZ" }, undefined, chaptersOf)).toThrow("unknown book XYZ");
  expect(missingRun("typo", false)).toContain("no run typo");
  expect(missingRun("new-1", true)).toContain("give --config");
});
