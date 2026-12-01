import { afterEach, beforeEach, expect, test } from "bun:test";
import { forget, loadBook, withProposals } from "./data";
import type { Manifest, ViewerData } from "./types";

const manifest = { books: [{ code: "JER", file: "JER.json" }, { code: "ISA", file: "ISA.json" }] } as unknown as Manifest;
const prop = (id: string) => ({ id }) as any;
let files: Record<string, unknown>, hits: string[], realFetch: typeof fetch;

beforeEach(() => {
  files = {}; hits = []; realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string) => {
    hits.push(u);
    return u in files ? new Response(JSON.stringify(files[u])) : new Response("Not found", { status: 404 });
  }) as unknown as typeof fetch;
  forget("JER"); forget("ISA");
});
afterEach(() => { globalThis.fetch = realFetch; });

test("a book carrying its own proposals keeps them", () => {
  const d = { proposals: [prop("a")] } as unknown as ViewerData;
  expect(withProposals(d, [prop("b")])).toBe(d);
  expect(withProposals({} as ViewerData, [prop("b")]).proposals).toEqual([prop("b")]);
});

test("books get the shared proposals, fetched once for all of them", async () => {
  files = { "data/JER.json": { book: "Jeremiah" }, "data/ISA.json": { book: "Isaiah" }, "data/glossary.json": { proposals: [prop("g")] } };
  expect((await loadBook(manifest, "JER")).proposals).toEqual([prop("g")]);
  expect((await loadBook(manifest, "ISA")).proposals).toEqual([prop("g")]);
  expect(hits.filter((h) => h === "data/glossary.json")).toHaveLength(1);
});

test("an older book file with proposals inside needs no shared file", async () => {
  files = { "data/JER.json": { proposals: [prop("own")] } };
  expect((await loadBook(manifest, "JER")).proposals).toEqual([prop("own")]);
  expect(hits).not.toContain("data/glossary.json");
});

test("no shared file means no proposals, not a failed book", async () => {
  files = { "data/JER.json": { book: "Jeremiah" } };
  expect((await loadBook(manifest, "JER")).proposals).toEqual([]);
});

test("forgetting a book fetches the shared proposals again", async () => {
  files = { "data/JER.json": {}, "data/glossary.json": { proposals: [prop("old")] } };
  await loadBook(manifest, "JER");
  files["data/glossary.json"] = { proposals: [prop("new")] };
  forget("JER");
  expect((await loadBook(manifest, "JER")).proposals).toEqual([prop("new")]);
});
