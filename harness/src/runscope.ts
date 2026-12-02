// What a run may hold: one book, real or mock, never both (A1-8, A1-10).

export interface RunScope { run_id: string; batches: Record<string, unknown>; book?: string; mock?: boolean }

/** "1,3" or "1-3" or "2,4-6", each a chapter the book has. Anything else is an error, not an empty run. */
export function parseChapters(spec: string, have: number[]): number[] {
  const out: number[] = [];
  for (const part of spec.split(",").map((s) => s.trim())) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) throw new Error(`--chapters "${spec}": use numbers like 1,2 or 1-3`);
    const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    if (b < a) throw new Error(`--chapters "${spec}": ${part} runs backwards`);
    for (let c = a; c <= b; c++) out.push(c);
  }
  const missing = out.filter((c) => !have.includes(c));
  if (missing.length) throw new Error(`--chapters "${spec}": the book has chapters 1 to ${Math.max(0, ...have)}, not ${missing.join(", ")}`);
  return [...new Set(out)];
}

/** Why --run names no run: a typo for commands that read a run, a missing --config for one that would start it. */
export function missingRun(run: string, create: boolean): string {
  return create ? `run ${run} is new: give --config (main.config.json for the main work), so it does not fall back to the pilot's.` : `no run ${run} in runs/. Check --run.`;
}

/** The book and chapters to run, checked: an unknown book or a bad --chapters is an error, not an empty run. */
export function runTarget(opts: { book?: string | boolean; chapters?: string | boolean }, scope: { books?: string[]; chapters?: number[] } | undefined, chaptersOf: (book: string) => number[]): { book: string; chapters: number[] } {
  if (!opts.book && scope?.books?.length === 0) throw new Error("Give --book (and --chapters): this config sets no default scope.");
  const book = String(opts.book || scope?.books?.[0] || "PHP");
  const have = chaptersOf(book);
  if (!have.length) throw new Error(`unknown book ${book}: use its OSIS code, such as RUT or JUD`);
  return { book, chapters: opts.chapters ? parseChapters(String(opts.chapters), have) : (scope?.chapters ?? have) };
}

/** The book a run was made for: recorded in its state, or read from its batch ids for runs made before it was. */
export function bookOfRun(s: RunScope): string | undefined {
  return s.book ?? Object.keys(s.batches)[0]?.split(".")[0];
}

/**
 * Bind a run to one book and to real or mock models. A run is the unit of book-level work (accepted text, the
 * consistency pass, lookups across the book, the viewer file), so a second book needs its own run id, and its
 * other chapters resume the same one. A mock run's accepted batches would be skipped by a real run on the same id.
 */
export function bindRun(s: RunScope, book: string, mock: boolean): void {
  const had = bookOfRun(s);
  if (had && had !== book) throw new Error(`run ${s.run_id} is for ${had}, not ${book}. Use one run id per book: give ${book} its own --run, and resume ${had} with --chapters.`);
  const started = Object.keys(s.batches).length > 0;
  if (started && s.mock !== undefined && s.mock !== mock) throw new Error(`run ${s.run_id} was made with ${s.mock ? "the mock model" : "real models"}; ${mock ? "a mock run needs its own --run" : "drop --mock, or use another --run"}.`);
  s.book = book;
  if (!started || s.mock === undefined) s.mock = mock;
}

export interface ManifestBook { code: string; run: string }

/** An export or save that would replace a book's viewer file with a different run's: the reason, or null when fine. */
export function manifestClash(books: ManifestBook[], code: string, run: string): string | null {
  const have = books.find((b) => b.code === code);
  if (!have || have.run === run) return null;
  return `${code} in the viewer is from run ${have.run}, not ${run}. Reload the page; to replace the book with ${run}, export it with --replace.`;
}
