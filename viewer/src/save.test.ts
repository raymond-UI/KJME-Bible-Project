import { expect, test } from "bun:test";
import { staleRun, validSave } from "./save";

test("a save names a run, a batch and answers", () => {
  expect(validSave({ run: "main-rut-1", batch: "RUT.1.b01", answers: [] })).toBe(true);
  expect(validSave({ run: "../x", batch: "RUT.1.b01", answers: [] })).toBe(false);
  expect(validSave({ run: "r", batch: "b" })).toBe(false);
  expect(validSave(null)).toBe(false);
});

test("a save from a page on another run of the book is refused (A1-8)", () => {
  const books = [{ code: "JUD", run: "main-jud-b" }];
  expect(staleRun(books, { run: "main-jud-b", batch: "JUD.1.b02", answers: [] })).toBeNull();
  expect(staleRun(books, { run: "main-rut-1", batch: "RUT.1.b01", answers: [] })).toBeNull();
  expect(staleRun(books, { run: "main-jud", batch: "JUD.1.b02", answers: [] })).toContain("now holds main-jud-b");
});
