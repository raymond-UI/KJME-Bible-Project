import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openGlossary } from "./context.js";

function roots() {
  const dir = mkdtempSync(join(tmpdir(), "kjme-ctx-"));
  writeFileSync(join(dir, "seed.json"), JSON.stringify({ entries: [{ id: "G-1", kjv_form: "thee", update: "you", status: "ratified" }] }));
  return { system: dir, harness: dir };
}

test("a run's own glossary ratifies by use; a shared one waits for a person", () => {
  const r = roots(), seed = { seed: "seed.json" };
  const own = openGlossary({ glossary: seed }, r, join(r.harness, "own.json"), false);
  const shared = openGlossary({ glossary: { ...seed, path: "shared.json" } }, r, join(r.harness, "own.json"), false);
  expect([own.path, shared.path]).toEqual([join(r.harness, "own.json"), join(r.harness, "shared.json")]);
  expect((own as any).autoRatify).toBe(true);
  expect((shared as any).autoRatify).toBe(false);
  expect(shared.entries.map((e) => e.id)).toEqual(["G-1"]);
});
