// Draws the picture people share, as a canvas: the words of one verse, what is asked or said about them, and the logo.
// Sizes are in hundredths of the width, so a story and a post share one design; text shrinks until it fits.
import { BOX, COLORS, SHAPES } from "./logo";
import { around, lines, type Piece, type Seg } from "./text";

/** A question for friends, a reviewer's own pick, or a finished change. */
export interface Picture {
  kind: "ask" | "pick" | "change";
  before: string; words: Piece[]; after: string;
  ref: string;
  /** A question: what is asked, and the wordings to choose from, if there are any. */
  ask?: string; options?: string[];
  /** A finished change: why, in a line or two. */
  why?: string;
  foot: string;
}
export type Shape = "story" | "post";
export const LETTERS = "ABCDEFGH";

const W = 1080, U = W / 100;
const SIZE: Record<Shape, { h: number; top: number; bottom: number; verse: number; ask: number; askGap: number; logo: number }> = {
  // A story keeps clear of Instagram's own name bar and reply box.
  story: { h: 1920, top: 25, bottom: 27, verse: 10.4, ask: 6, askGap: 9, logo: 17 },
  post: { h: 1350, top: 9, bottom: 9, verse: 8.6, ask: 5.2, askGap: 5, logo: 15 },
};
const SIDE = 9, MAX_VERSE = 130;
const SERIF = `"Literata", Georgia, "Times New Roman", serif`, SANS = `"Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif`;

interface Look { bg: string; ink: string; soft: string; old: string; strike: string; now: string; nowBg: string; mark: string; logo: string[] }
const LOOK: Record<Picture["kind"], Look> = {
  ask: { bg: "#0d7a6a", ink: "#fff", soft: "#d3e7e3", old: "#d3e7e3", strike: "#fff", now: "#fff", nowBg: "#0b6658", mark: "#fff", logo: COLORS.green },
  pick: { bg: "#fff", ink: "#1d2027", soft: "#5d6370", old: "#767c88", strike: "#c8343a", now: "#127a43", nowBg: "#e3f4e9", mark: "#0d7a6a", logo: COLORS.light },
  change: { bg: "#1e1f21", ink: "#e7e6e3", soft: "#bdbcb9", old: "#a9a8a5", strike: "#e98b8c", now: "#86cfa3", nowBg: "#263a2e", mark: "#7cbfb1", logo: COLORS.dark },
};

type Ctx = CanvasRenderingContext2D;
/** A part of the picture, measured but not yet drawn. */
interface Block { gap: number; h: number; draw(y: number): void }

function bar(c: Ctx, x: number, y: number, w: number, h: number, color: string): void { c.fillStyle = color; c.fillRect(x, y, w, h); }

/** One styled stretch of the verse, on its baseline. */
function segment(c: Ctx, s: Seg, left: number, base: number, size: number, look: Look): void {
  const x = left + s.x, thick = size * 0.065;
  if (s.as === "new") { bar(c, x - size * 0.08, base - size * 0.86, s.w + size * 0.16, size * 1.12, look.nowBg); bar(c, x - size * 0.08, base + size * 0.22, s.w + size * 0.16, thick, look.now); }
  c.fillStyle = s.as === "old" ? look.old : s.as === "new" ? look.now : look.ink;
  c.fillText(s.t, x, base);
  if (s.as === "old") bar(c, x, base - size * 0.28, s.w, thick, look.strike);
  if (s.as === "mark") bar(c, x, base + size * 0.18, s.w, thick, look.mark);
}

/** Wrapped text as a block. */
function text(c: Ctx, pieces: Piece[], o: { font: (px: number) => string; size: number; lead: number; gap: number; x: number; w: number; look: Look }): Block {
  const size = o.size * U, lead = size * o.lead;
  c.font = o.font(size);
  const ls = lines(pieces, o.w * U, (t) => c.measureText(t).width);
  return { gap: o.gap * U, h: ls.length * lead, draw(y) {
    c.font = o.font(size);
    ls.forEach((l, i) => l.forEach((s) => segment(c, s, o.x * U, y + i * lead + lead / 2 + size * 0.33, size, o.look)));
  } };
}

const serif = (px: number) => `400 ${px}px ${SERIF}`, sans = (weight: number) => (px: number) => `${weight} ${px}px ${SANS}`;

/** A wording to choose, lettered, in a white box. */
function option(c: Ctx, label: string, i: number, k: number): Block {
  const look = { ...LOOK.pick, ink: "#1d2027" }, pad = 3.4 * k, letter = 5 * k;
  const t = text(c, [{ t: label }], { font: serif, size: 6.6 * k, lead: 1.2, gap: 0, x: SIDE + 4.4 * k + letter + 4 * k, w: 100 - 2 * SIDE - 8.8 * k - letter - 4 * k, look });
  return { gap: (i ? 2.6 : 3.5) * k * U, h: t.h + 2 * pad * U, draw(y) {
    c.fillStyle = "#fff"; c.beginPath(); c.roundRect(SIDE * U, y, W - 2 * SIDE * U, this.h, 4 * k * U); c.fill();
    c.font = sans(700)(letter * U); c.fillStyle = "#0d7a6a"; c.fillText(LETTERS[i] ?? "", (SIDE + 4.4 * k) * U, y + this.h / 2 + letter * U * 0.36);
    t.draw(y + pad * U);
  } };
}

/** Everything above the logo, at `k` times full size. */
function blocks(c: Ctx, p: Picture, shape: Shape, k: number): Block[] {
  const s = SIZE[shape], look = LOOK[p.kind], w = 100 - 2 * SIDE, at = { x: SIDE, w, look };
  const [before, after] = around(p.before, p.after, MAX_VERSE);
  const out = [
    text(c, [{ t: before }, ...p.words, { t: after }], { ...at, font: serif, size: s.verse * k, lead: 1.3, gap: 0 }),
    text(c, [{ t: p.ref }], { ...at, look: { ...look, ink: look.soft }, font: sans(600), size: 4.4 * Math.max(k, 0.8), lead: 1.3, gap: 3.5 * k }),
  ];
  if (p.why) out.push(text(c, [{ t: p.why }], { ...at, look: { ...look, ink: look.soft }, font: sans(400), size: 5.2 * k, lead: 1.45, gap: 6 * k }));
  if (p.ask) out.push(text(c, [{ t: p.ask }], { ...at, font: sans(600), size: s.ask * k, lead: 1.25, gap: s.askGap * k }));
  return out.concat((p.options ?? []).map((o, i) => option(c, o, i, k)));
}

const total = (bs: Block[]) => bs.reduce((a, b) => a + b.gap + b.h, 0);

/** Draws the logo `h` high and gives its width. */
function mark(c: Ctx, colors: string[], x: number, y: number, h: number): number {
  const k = h / BOX.h;
  c.save(); c.translate(x, y); c.scale(k, k); c.translate(-BOX.x, -BOX.y);
  SHAPES.forEach(({ d, line, round }, i) => {
    const path = new Path2D(d);
    c.fillStyle = c.strokeStyle = colors[i]!;
    if (line) { c.lineWidth = line; c.lineCap = round ? "round" : "butt"; c.stroke(path); } else c.fill(path);
  });
  c.restore();
  return BOX.w * k;
}

function foot(c: Ctx, p: Picture, y: number, h: number): void {
  const look = LOOK[p.kind], x = SIDE * U + mark(c, look.logo, SIDE * U, y, h) + 4 * U, size = 4.6 * U;
  c.font = sans(600)(size); c.fillStyle = look.ink; c.fillText(p.foot, x, y + h / 2 - size * 0.25);
  c.font = sans(500)(size); c.fillStyle = look.soft; c.fillText("kjmebible.com", x, y + h / 2 + size * 1.05);
}

/** Draws the picture, and says how far the text had to shrink (1 is full size). */
export function draw(canvas: HTMLCanvasElement, p: Picture, shape: Shape): number {
  const s = SIZE[shape], c = canvas.getContext("2d")!;
  canvas.width = W; canvas.height = s.h;
  bar(c, 0, 0, W, s.h, LOOK[p.kind].bg);
  const room = s.h - (s.top + s.bottom + s.logo + 5) * U;
  let k = 1, bs = blocks(c, p, shape, k);
  while (total(bs) > room && k > 0.4) { k -= 0.04; bs = blocks(c, p, shape, k); }
  let y = s.top * U + Math.max(0, (room - total(bs)) / 2);
  for (const b of bs) { y += b.gap; b.draw(y); y += b.h; }
  foot(c, p, s.h - (s.bottom + s.logo) * U, s.logo * U);
  return k;
}
