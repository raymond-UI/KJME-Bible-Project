// The words on a shared picture: trimming a long verse around the ones that matter, and breaking lines.

/** A stretch of text: plain, underlined (the words in question), struck out, or new. */
export interface Piece { t: string; as?: "mark" | "old" | "new" }
/** A stretch of one line, placed. */
export interface Seg extends Piece { x: number; w: number }
export type Measure = (text: string) => number;

const STOP = /[.,;:?!]\s+/g;

/** The last `room` characters, from a word; from a clause if one starts early enough. Says it was cut with "…". */
function tail(s: string, room: number): string {
  if (s.length <= room) return s;
  let t = s.slice(s.length - room).replace(/^\S*\s+/, "");
  const stop = [...t.matchAll(STOP)].find((m) => m.index < t.length * 0.45);
  if (stop) t = t.slice(stop.index + stop[0].length);
  return `…\u00a0${t}`;
}

/** The first `room` characters, to a word; to the end of a clause if one ends late enough. */
function head(s: string, room: number): string {
  if (s.length <= room) return s;
  let t = s.slice(0, room).replace(/\s+\S*$/, "");
  const stop = [...t.matchAll(STOP)].findLast((m) => m.index > t.length * 0.55);
  if (stop) t = t.slice(0, stop.index);
  return `${t.replace(/[\s.,;:]+$/, "")}\u00a0…`;
}

/** The verse either side of the words that matter, cut to about `max` characters, whichever side has room to spare. */
export function around(before: string, after: string, max: number): [string, string] {
  if (before.length + after.length <= max) return [before, after];
  const half = max / 2;
  const b = Math.min(before.length, Math.max(half, max - after.length)), a = Math.min(after.length, max - b);
  return [tail(before, b), head(after, a)];
}

interface Word { pieces: Piece[]; gap: Piece["as"] | "none" }

/** Words, each kept whole even where its letters change style ("needs" and its full stop). */
function words(pieces: Piece[]): Word[] {
  const parts = pieces.flatMap((p) => p.t.split(/([^\S\u00a0]+)/).filter(Boolean).map((t) => ({ t, as: p.as })));
  const out: Word[] = [{ pieces: [], gap: "none" }];
  for (const p of parts) {
    const last = out.at(-1)!;
    if (p.t.trim()) last.pieces.push(p);
    else if (last.pieces.length) { last.gap = p.as; out.push({ pieces: [], gap: "none" }); }
  }
  return out.filter((w) => w.pieces.length);
}

/** The pieces in lines no wider than `width`. Neighbours in the same style join, so an underline runs unbroken. */
export function lines(pieces: Piece[], width: number, measure: Measure): Seg[][] {
  const out: Seg[][] = [];
  let line: Seg[] = [], x = 0, gap: Word["gap"] = "none";
  const add = (p: Piece) => {
    const last = line.at(-1);
    if (last && last.as === p.as) { last.t += p.t; last.w = measure(last.t); } else line.push({ ...p, x, w: measure(p.t) });
    x = line.at(-1)!.x + line.at(-1)!.w;
  };
  for (const w of words(pieces)) {
    const wide = w.pieces.reduce((a, p) => a + measure(p.t), 0);
    if (line.length && x + measure(" ") + wide > width) { out.push(line); line = []; x = 0; }
    else if (line.length) add({ t: " ", as: gap === w.pieces[0]!.as ? w.pieces[0]!.as : undefined });
    w.pieces.forEach(add);
    gap = w.gap;
  }
  if (line.length) out.push(line);
  return out;
}
