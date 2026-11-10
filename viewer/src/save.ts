// Server-side checks on a save request, kept apart from serve.ts so they can be tested.

const ID = /^[\w.-]+$/;

export interface ResolveBody { run: string; batch: string; answers: unknown[] }
export const validSave = (b: any): b is ResolveBody => !!b && ID.test(String(b.run)) && ID.test(String(b.batch)) && Array.isArray(b.answers);

/** Why a save from a page built on another run must be refused, or null (A1-8): the viewer holds one run per book. */
export function staleRun(books: { code: string; run: string }[], { run, batch }: ResolveBody): string | null {
  const have = books.find((b) => b.code === batch.split(".")[0]);
  if (!have || have.run === run) return null;
  return `This page shows run ${run}, but the viewer now holds ${have.run}. Reload the page and answer again.`;
}
