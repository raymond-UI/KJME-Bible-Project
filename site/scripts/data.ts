// Writes public/data/: the list of finished books, and one file per book with its text and every change.
// Only the KJV, the edited text and the reasons go out. Reference data (lexicons, lookups) never does.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readerReason } from "./reasons";
import type { Book, Change, Run, Verse } from "../web/model";

interface ViewerRun { t: string; c?: string; k?: string; m?: string }
interface ViewerVerse { id: string; ch: number; v: number; batch: string; runs: { read: ViewerRun[]; kjv: ViewerRun[]; inline: ViewerRun[] } }
interface Accepted { changes: { id: string; category: string; reason: string; kjv: { text: string }; update: { text: string } }[] }

const root = join(import.meta.dir, "..");
const out = join(root, "public", "data");
mkdirSync(out, { recursive: true });

const books = JSON.parse(readFileSync(join(root, "books.json"), "utf8")) as { code: string; name: string; run: string }[];
const runs = (rs: ViewerRun[]): Run[] => rs.map((r) => [r.t, r.c ?? "", r.k ?? "", r.m ?? ""]);

for (const b of books) {
  const dir = join(root, b.run);
  const viewer = JSON.parse(readFileSync(join(dir, "viewer-data.json"), "utf8")) as { verses: ViewerVerse[] };
  const accepted = JSON.parse(readFileSync(join(dir, "accepted.json"), "utf8")) as Record<string, Accepted>;
  const verses: Verse[] = viewer.verses.map((v) => {
    const changes: Record<string, Change> = {};
    for (const c of accepted[v.id]?.changes ?? []) changes[c.id] = [c.kjv.text, c.update.text, c.category, readerReason(c.reason, c.category, c.kjv.text, c.update.text)];
    return [v.ch, v.v, runs(v.runs.read), runs(v.runs.kjv), runs(v.runs.inline), changes, v.batch];
  });
  const book: Book = { code: b.code, name: b.name, verses };
  writeFileSync(join(out, `${b.code}.json`), JSON.stringify(book));
}
writeFileSync(join(out, "books.json"), JSON.stringify(books.map(({ code, name }) => ({ code, name }))));
console.log(`Wrote ${books.length} book(s) to public/data.`);
