// A person's ruling on a consistency drift group: how one KJV form should read in each verse shown. A verse may
// have kept the form or already changed it, so a ruling rewrites the form wherever it now sits in the accepted text.
import { HUMAN, type CandVerse, type RawChange, type RawVerse } from "./checks.js";
import { norm, rawChange } from "./hold.js";
import { align, hunks, locate, matchCase, tokenize, type Hunk } from "./text.js";

/** How the form should read in one verse: `wording` null keeps the KJV word. */
export interface DriftAnswer { verse_id: string; wording: string | null }

/** Where one KJV token now sits, as a range of accepted tokens: itself if kept, else what its change put there. */
function tokenNow(i: number, r: [number, number], al: { aToB: number[] }, hs: Hunk[]): [number, number] | null {
  const j = al.aToB[i]!;
  if (j >= 0) return [j, j + 1];
  const h = hs.find((x) => x.a[0] <= i && i < x.a[1])!;
  if (r[0] <= h.a[0] && h.a[1] <= r[1]) return h.b;
  if (h.a[1] - h.a[0] !== h.b[1] - h.b[0]) return null;
  const k = h.b[0] + i - h.a[0];
  return [k, k + 1];
}

/**
 * Where a KJV span now sits in the accepted text, as character offsets: the same words if kept, or the words that
 * replaced them. A change reaching past the span must swap word for word ("unto thee" to "to you") to be split.
 */
export function placeNow(kjvText: string, text: string, span: string): { start: number; end: number } | null {
  const K = tokenize(kjvText), D = tokenize(text), r = locate(K, span);
  if (!r) return null;
  const al = align(K, D), hs = hunks(K, D, al);
  let lo = Infinity, hi = -Infinity;
  for (let i = r[0]; i < r[1]; i++) {
    const t = tokenNow(i, r, al, hs);
    if (!t) return null;
    if (t[1] > t[0]) { lo = Math.min(lo, t[0]); hi = Math.max(hi, t[1]); }
  }
  return hi > lo ? { start: D[lo]!.start, end: D[hi - 1]!.end } : null;
}

const same = (a: string, b: string) => norm(a) === norm(b);

type Placed = { text: string; changes?: { kjv?: { start: number; end: number }; update?: { start: number; end: number } }[] };

/** Where the form sits in an accepted verse: the words its own change put there when it has one (neighbouring
 * changes can merge into one rewrite the texts alone cannot split), else found by aligning the texts. */
export function placeIn(kjvText: string, v: Placed, form: string): { start: number; end: number } | null {
  const s = spanIn(kjvText, form);
  const own = s && v.changes?.find((c) => c.kjv?.start === s[0] && c.kjv?.end === s[1] && c.update);
  return own ? { start: own.update!.start, end: own.update!.end } : placeNow(kjvText, v.text, form);
}

/** The accepted verse with the form reading `wording` (or the KJV word), its change list to match; a string says why not. */
export function reword(kjvText: string, v: CandVerse, form: string, wording: string | null, by: string): RawVerse | string {
  const own = v.changes.filter((c) => !c.auto);
  const span = spanIn(kjvText, form);
  if (!span) return `${v.id}: "${form}" is not in the KJV verse`;
  const [fs, fe] = span;
  // Changes inside the form ("thence" in "from thence") give way to the ruling on the whole form; one that reaches past it cannot.
  const overlaps = own.filter((x) => x.kjv.start < fe && x.kjv.end > fs);
  const wider = overlaps.find((x) => x.kjv.start < fs || x.kjv.end > fe);
  if (wider) return `${v.id}: "${form}" is changed as part of "${wider.kjv.text}"; edit it by hand`;
  const p = placeIn(kjvText, v, form);
  if (!p) return `${v.id}: "${form}" is not found in the accepted text`;
  const inside = overlaps, c = inside[0], kjvWord = kjvText.slice(fs, fe);
  const now = v.text.slice(p.start, p.end), next = matchCase(now, wording ?? kjvWord);
  const changes: RawChange[] = own.filter((x) => !inside.includes(x)).map(rawChange);
  if (wording !== null) changes.push({ kjv: form, update: wording, category: c?.category ?? "archaic_word", reason: `Made consistent by ${by}.`, source: HUMAN });
  return { id: v.id, text: v.text.slice(0, p.start) + next + v.text.slice(p.end), changes };
}

/** The character range of a phrase in the KJV text. */
function spanIn(kjvText: string, form: string): [number, number] | null {
  const K = tokenize(kjvText), r = locate(K, form);
  return r && [K[r[0]]!.start, K[r[1] - 1]!.end];
}

/** Whether a verse already reads the form as asked. */
export function readsAs(kjvText: string, v: CandVerse, form: string, wording: string | null): boolean {
  const p = placeIn(kjvText, v, form);
  return !!p && same(v.text.slice(p.start, p.end), wording ?? form);
}

/** drift-rule's --answers: each verse once, with a wording or null. */
export function driftAnswersArg(raw: unknown): DriftAnswer[] {
  const list = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!Array.isArray(list) || !list.length) throw new Error("give --answers '[{verse_id, wording}]'");
  const out = list.map((a: any) => {
    if (typeof a?.verse_id !== "string") throw new Error("each answer needs a verse_id");
    const w = typeof a.wording === "string" && a.wording.trim() ? a.wording.trim() : null;
    return { verse_id: a.verse_id, wording: w };
  });
  if (new Set(out.map((a) => a.verse_id)).size < out.length) throw new Error("a verse is answered twice");
  return out;
}
