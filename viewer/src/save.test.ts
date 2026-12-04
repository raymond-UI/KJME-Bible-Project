import { expect, test } from "bun:test";
import { acceptsGzip, coalesced, dataPlan, driftArgs, listenHost, readReply, resolveArgs, ruleArgs, sameOrigin, saveReply, staleRun, validDrift, validRule, validSave } from "./save";

test("a save names a run, a batch and answers", () => {
  expect(validSave({ run: "main-rut-1", batch: "RUT.1.b01", answers: [] })).toBe(true);
  expect(validSave({ run: "../x", batch: "RUT.1.b01", answers: [] })).toBe(false);
  expect(validSave({ run: "r", batch: "b" })).toBe(false);
  expect(validSave(null)).toBe(false);
});

test("a save confirmed with many others at once is marked bulk for the harness", () => {
  const b = { run: "main-GEN", batch: "GEN.1.b01", answers: [] };
  expect(validSave({ ...b, bulk: true })).toBe(true);
  expect(validSave({ ...b, bulk: "yes" })).toBe(false);
  expect(resolveArgs({ ...b, bulk: true }).slice(-1)).toEqual(["--bulk"]);
  expect(resolveArgs({ ...b, question: "Q-x", bulk: true })).toEqual(["answer-question", "--run", "main-GEN", "--question", "Q-x", "--answers", "[]", "--bulk"]);
  expect(resolveArgs(b)).not.toContain("--bulk");
});

test("an id can't be a path or a flag (A1-16a)", () => {
  for (const run of ["..", "a..b", "--mock", "-x", ".hidden", "a/b", ""]) expect(validSave({ run, batch: "RUT.1.b01", answers: [] })).toBe(false);
  expect(validSave({ run: "main_rut-1.2", batch: "RUT.1.b01", answers: [] })).toBe(true);
});

test("only pages served here may save, and only this machine listens unless the LAN is opened (A1-16a)", () => {
  expect(sameOrigin(null, "localhost:3000")).toBe(true);
  expect(sameOrigin("http://localhost:3000", "localhost:3000")).toBe(true);
  expect(sameOrigin("https://evil.example", "localhost:3000")).toBe(false);
  expect(sameOrigin("null", "localhost:3000")).toBe(false);
  expect(listenHost({})).toBe("127.0.0.1");
  expect(listenHost({ KJME_ALLOW_LAN: "1" })).toBe("0.0.0.0");
});

test("a save from a page on another run of the book is refused (A1-8)", () => {
  const books = [{ code: "JUD", run: "main-jud-b" }];
  expect(staleRun(books, { run: "main-jud-b", batch: "JUD.1.b02", answers: [] })).toBeNull();
  expect(staleRun(books, { run: "main-rut-1", batch: "RUT.1.b01", answers: [] })).toBeNull();
  expect(staleRun(books, { run: "main-jud", batch: "JUD.1.b02", answers: [] })).toContain("now holds main-jud-b");
});

test("a resolve that worked with an export that failed reads as saved, with what to do (A1-16c)", () => {
  expect(saveReply("run hold first", null)).toEqual({ status: 500, body: "run hold first" });
  const ok = saveReply(null, null), half = saveReply(null, "disk full");
  expect(readReply("main-rut", ok.status, ok.body)).toEqual({ saved: true, note: null });
  const r = readReply("main-rut", half.status, half.body);
  expect(r.saved).toBe(true);
  expect(r.note).toContain("disk full");
  expect(r.note).toContain("export-viewer --run main-rut");
  expect(readReply("main-rut", 500, "run hold first")).toEqual({ saved: false, note: "run hold first" });
  expect(readReply("main-rut", 409, "")).toEqual({ saved: false, note: "The server said 409." });
});

test("glossary rulings name entries by id and a known verdict, and become one harness command", () => {
  const ok = { run: "main-GEN", rulings: [{ id: "g-unto-besides", verdict: "narrow", applies_when: "with wives" }] };
  expect(validRule(ok)).toBe(true);
  expect(validRule({ ...ok, rulings: [] })).toBe(false);
  expect(validRule({ ...ok, rulings: [{ id: "--by", verdict: "approve" }] })).toBe(false);
  expect(validRule({ ...ok, rulings: [{ id: "g-a", verdict: "maybe" }] })).toBe(false);
  expect(ruleArgs(ok)).toEqual(["glossary-rule", "--run", "main-GEN", "--rulings", JSON.stringify(ok.rulings)]);
});

test("a drift ruling names a run, a group with its punctuation, and a wording or null per verse", () => {
  const ok = { run: "main-GEN", group: "G-GEN-said-unto-him-,-behold", answers: [{ verse_id: "GEN.24.3", wording: "to" }, { verse_id: "GEN.1.9", wording: null }] };
  expect(validDrift(ok)).toBe(true);
  expect(validDrift({ ...ok, group: "--run" })).toBe(false);
  expect(validDrift({ ...ok, group: "G-has space" })).toBe(false);
  expect(validDrift({ ...ok, answers: [{ verse_id: "GEN.1.9", wording: " " }] })).toBe(false);
  expect(validDrift({ ...ok, answers: [] })).toBe(false);
  expect(driftArgs(ok)).toEqual(["drift-rule", "--run", "main-GEN", "--group", ok.group, "--answers", JSON.stringify(ok.answers)]);
});

test("a refresh asked for while one runs folds into a single rerun over every book", async () => {
  const seen: (string | null)[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const run = coalesced<string>(async (a) => { seen.push(a); if (seen.length === 1) await gate; });
  const first = run("GEN");
  void run("EXO"); void run("LEV");
  release(); await first;
  expect(seen).toEqual(["GEN", null]);
});

test("a book goes gzipped only to a browser that takes gzip", () => {
  expect(acceptsGzip("gzip, deflate, br, zstd")).toBe(true);
  expect(acceptsGzip("br;q=1.0, gzip;q=0.8")).toBe(true);
  expect(acceptsGzip("gzip;q=0")).toBe(false);
  expect(acceptsGzip("identity")).toBe(false);
  expect(acceptsGzip(null)).toBe(false);
});

test("a book file is refused if it isn't one, skipped if the browser has it, else sent gzipped when taken", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  expect(dataPlan("../x.json", true, '"1"', h({})).status).toBe(404);
  expect(dataPlan("MRK.json", false, '"1"', h({})).status).toBe(404);
  expect(dataPlan("MRK.json", true, '"1"', h({ "if-none-match": '"1"' })).status).toBe(304);
  expect(dataPlan("MRK.json", true, '"2"', h({ "if-none-match": '"1"', "accept-encoding": "gzip" }))).toEqual({ status: 200, body: null, gzip: true, extra: { "Content-Encoding": "gzip" } });
  expect(dataPlan("MRK.json", true, '"2"', h({})).gzip).toBe(false);
});
