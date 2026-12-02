// Materialize agent output into a full candidate (offsets, pronoun marks, italics, mechanical change log)
// and run the deterministic checks (checks/CHECKS.md). Agents give text + changes; code computes the rest.
import { align, hunks, locate, locateAll, spanOf, tokenize, words, type Token } from "./text.js";
import type { PretaggedVerse, PretagItem, PronounMark, Tables } from "./pretag.js";
import { isNounArt } from "./pretag.js";
import { appliesIn, type Glossary, type GlossaryEntry } from "./glossary.js";
import type { Span } from "./source.js";
import { bePerfectLeft, bePerfects, invertedLeft, pairPronouns } from "./order.js";

export interface RawChange {
  kjv: string; update: string; category: string; reason: string;
  glossary_id?: string | null; uncertain?: boolean; evidence?: { lookup_id: string; note: string }[]; source?: string;
}
export interface RawVerse { id: string; text: string; changes: RawChange[] }
export interface Change {
  id: string; verse_id: string; kjv: { start: number; end: number; text: string }; update: { start: number; end: number; text: string };
  category: string; reason: string; glossary_id: string | null; uncertain: boolean;
  evidence: { lookup_id: string; note: string }[]; auto: boolean; source?: string;
}
export interface CandVerse { id: string; text: string; pronoun_marks: PronounMark[]; italics: Span[]; changes: Change[] }
export interface Candidate {
  id: string; batch_id: string; author: string; attempt: number; verses: CandVerse[];
  glossary_proposals: any[]; notes: string; eligible?: boolean;
  /** Words the translator kept but was unsure of (A2-W5). */
  doubts?: { verse_id: string; kjv: string; question?: string }[];
}
export interface CheckResult { check: string; severity: "hard" | "warning"; passed: boolean; verse_id: string | null; detail: string }
export interface CheckReport {
  candidate_id: string; passed: boolean; results: CheckResult[];
  metrics: { change_count: number; optional_change_count: number; word_delta: number; chars_changed_ratio: number };
}

const YOU = new Set(["you", "your", "yours"]);
/** Pretags the code applies and logs itself, with the rule each follows. */
const MECHANICAL: Record<string, string> = { pronoun: "R1", verb_form: "R2", spelling: "R10" };

/** Flagged -eth/-est forms with no table entry that still stand, unchanged, in the update. */
const untabledLeft = (pretag: PretagItem[], aToB: number[], U: Token[]): string[] =>
  pretag.filter((p) => p.tag === "verb_form" && p.mandatory_update === null && U[aToB[p.i] ?? -1]?.norm === p.text.toLowerCase()).map((p) => p.text);
const NUMBER_WORDS = new Set("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty hundred thousand".split(" "));

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = new Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]; prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

type GlossaryTag = { i: number; text: string; g: GlossaryEntry };

const active = (g: GlossaryEntry) => g.status === "ratified" || g.status === "provisional";

/**
 * Glossary tags grouped by the KJV words they cover: several entries on one word are its senses. A word is checked
 * once one of its senses is active, and then every sense not rejected counts, so a word kept in its ordinary sense
 * (a `KEEP` sibling still `proposed`) does not warn.
 */
function glossaryGroups(pretag: PretaggedVerse["pretag"], glossary: Glossary): GlossaryTag[][] {
  const groups = new Map<string, GlossaryTag[]>();
  for (const p of pretag) {
    const g = p.tag === "glossary" ? glossary.get(p.glossary_id!) : undefined;
    if (!g || g.status === "rejected") continue;
    const k = `${p.i}:${p.text.toLowerCase()}`;
    groups.set(k, [...(groups.get(k) ?? []), { i: p.i, text: p.text, g }]);
  }
  return [...groups.values()].filter((group) => group.some((t) => active(t.g)));
}

/** C6 for one word: a hard failure if an entry pins this verse and is not followed; a warning if no sense is followed. */
export function glossaryVerdict(group: GlossaryTag[], verseId: string, text: string, kept: (i: number) => boolean): { hard: boolean; detail: string } | null {
  const lower = text.toLowerCase();
  const followed = (t: GlossaryTag) => t.g.update === "KEEP" ? kept(t.i) : lower.includes(t.g.update.toLowerCase());
  const pinned = group.filter((t) => active(t.g) && (t.g.examples ?? []).includes(verseId));
  if (pinned.length && !pinned.some(followed)) {
    const g = pinned[0]!.g;
    return { hard: true, detail: `glossary ${g.id} pins "${g.kjv_form}" -> "${g.update}" in this verse` };
  }
  if (group.some(followed)) return null;
  const senses = group.map((t) => `${t.g.id} ("${t.g.update}")`).join(" or ");
  return { hard: false, detail: `"${group[0]!.text}" not rendered per ${senses}; reviewers judge the sense` };
}

/** True when the range lies in, or (for an insertion) touches, a hunk with a token no change has covered yet. */
const inOpenHunk = (r: [number, number], hs: { a: [number, number] }[], cover: Set<number>) => hs.some((h) => {
  if (h.a[0] === h.a[1]) return r[0] <= h.a[0] && r[1] >= h.a[0];
  const lo = Math.max(r[0], h.a[0]), hi = Math.min(r[1], h.a[1]);
  for (let i = lo; i < hi; i++) if (!cover.has(i)) return true;
  return false;
});

/**
 * Where a change's KJV words are: the first occurrence inside an edit no change has claimed, else the first
 * occurrence (A1-6). "was" in John 1:1 occurs three times; the change belongs to the one the text altered.
 */
function placeKjv(tokens: Token[], phrase: string, hs: { a: [number, number] }[], cover: Set<number>): [number, number] | null {
  const all = locateAll(tokens, phrase, cover);
  return all.find((r) => inOpenHunk(r, hs, cover)) ?? all[0] ?? null;
}

/** A capital word inside a glossary form that changes ("Holy Ghost", "Unto" opening a quote) is not a name (C9). */
// A number inside any glossary form, or a capital word inside a glossary form that changes, is not checked by C9.
function glossaryExempt(v: PretaggedVerse, i: number, end: number, isNum: boolean, glossary: Glossary): boolean {
  return isNum ? v.pretag.some((p) => p.tag === "glossary" && p.i === i) : inChangingGlossaryForm(v, i, end, glossary);
}

function inChangingGlossaryForm(v: PretaggedVerse, i: number, end: number, glossary: Glossary): boolean {
  return v.pretag.some((p) => {
    if (p.tag !== "glossary" || p.i > i || end > p.end) return false;
    const g = glossary.get(p.glossary_id!);
    return !!g && g.status !== "rejected" && g.update !== "KEEP";
  });
}

export function materialize(
  raw: { verses: RawVerse[]; glossary_proposals?: any[]; notes?: string; doubts?: any[] },
  meta: { id: string; batch_id: string; author: string; attempt: number },
  verses: PretaggedVerse[], tables: Tables, glossary: Glossary,
): { candidate: Candidate; report: CheckReport } {
  const results: CheckResult[] = [];
  const fail = (check: string, verse_id: string | null, detail: string) => results.push({ check, severity: "hard", passed: false, verse_id, detail });
  const warn = (check: string, verse_id: string | null, detail: string) => results.push({ check, severity: "warning", passed: false, verse_id, detail });
  const archaic = new Set([...tables.pronouns.filter((p) => p.update !== p.kjv).map((p) => p.kjv),
    ...Object.keys(tables.verbs_second_singular), ...Object.keys(tables.verbs_third_singular),
    ...Object.keys(tables.verbs_past ?? {}), ...Object.keys(tables.spellings ?? {})]);

  // C1: verse ids present and in order
  const ids = verses.map((v) => v.id), got = (raw.verses ?? []).map((v) => v.id);
  if (JSON.stringify(ids) !== JSON.stringify(got)) fail("C1", null, `verse ids ${JSON.stringify(got)} do not match batch ${JSON.stringify(ids)}`);

  let n = 0, agentChanges = 0, optional = 0, wordDelta = 0, lev = 0, kjvLen = 0;
  const out: CandVerse[] = [];
  for (const v of verses) {
    const rv = raw.verses?.find((x) => x.id === v.id);
    if (!rv) { out.push({ id: v.id, text: v.text, pronoun_marks: [], italics: [], changes: [] }); continue; }
    const text = rv.text.trim();
    const K = v.tokens, M = tokenize(v.mechanical.text), U = tokenize(text);
    const al = align(M, U);
    const hs = hunks(M, U, al);
    /** Where a KJV verb went: its aligned token, else the first word of the stretch that replaced it. */
    const verbOf = (i: number, h: { b: [number, number] }) => al.aToB[i] >= 0 ? al.aToB[i] : (h.b[1] > h.b[0] && U[h.b[0]].word ? h.b[0] : -1);
    const coverA = new Set<number>(), coverB = new Set<number>();
    const changes: Change[] = [];
    const ranges: { a: [number, number]; b: [number, number]; c: Change }[] = [];

    // Agent changes: locate KJV side in KJV tokens (or mechanical), update side in the update text.
    for (const rc of rv.changes ?? []) {
      let a = placeKjv(K, rc.kjv, hs, coverA) ?? placeKjv(M, rc.kjv, hs, coverA);
      const estB = a ? (al.aToB.slice(0, a[0]).filter((x) => x >= 0).pop() ?? -1) + 1 : 0;
      let b = rc.update.trim() === "" ? ([estB, estB] as [number, number]) : locate(U, rc.update, estB, coverB);
      if (!a) { fail("C2", v.id, `change kjv text "${rc.kjv}" not found in the KJV verse`); continue; }
      if (!b) { fail("C2", v.id, `change update text "${rc.update}" not found in the updated verse`); continue; }
      for (let i = a[0]; i < a[1]; i++) coverA.add(i);
      for (let j = b[0]; j < b[1]; j++) coverB.add(j);
      const c: Change = {
        id: `c${++n}`, verse_id: v.id,
        kjv: { ...spanOf(K, a), text: v.text.slice(spanOf(K, a).start, spanOf(K, a).end) },
        update: { ...spanOf(U, b), text: text.slice(spanOf(U, b).start, spanOf(U, b).end) },
        category: rc.category, reason: rc.reason, glossary_id: rc.glossary_id ?? null, uncertain: !!rc.uncertain,
        evidence: rc.evidence ?? [], auto: false, source: rc.source,
      };
      changes.push(c); ranges.push({ a, b, c }); agentChanges++;
      const g = c.glossary_id ? glossary.get(c.glossary_id) : undefined;
      if (!g || !(g.examples ?? []).includes(v.id)) optional++;
      // C7: additions
      if (words(rc.update) > Math.max(2, 2 * words(rc.kjv))) warn("C7", v.id, `change "${rc.kjv}" -> "${rc.update}" adds words; reason must justify (R9)`);
    }

    // C2: every hunk covered
    for (const h of hs) {
      const missA = [...Array(h.a[1] - h.a[0]).keys()].map((k) => h.a[0] + k).filter((i) => !coverA.has(i));
      const missB = [...Array(h.b[1] - h.b[0]).keys()].map((k) => h.b[0] + k).filter((j) => !coverB.has(j));
      if (missA.length || missB.length) {
        const ka = missA.map((i) => M[i].text).join(" "), ub = missB.map((j) => U[j].text).join(" ");
        fail("C2", v.id, `unlogged edit: "${ka}" -> "${ub}"`);
      }
    }

    // Mechanical changes, logged by code (pronouns, table verb forms and spellings that survive into the text).
    for (const p of v.pretag) {
      if (!MECHANICAL[p.tag] || !p.mandatory_update) continue;
      if (K[p.i].norm === M[p.i].norm) continue;
      const j = al.aToB[p.i];
      if (j < 0 || coverA.has(p.i)) continue;
      changes.push({
        id: `c${++n}`, verse_id: v.id, kjv: { start: K[p.i].start, end: K[p.i].end, text: K[p.i].text },
        update: { start: U[j].start, end: U[j].end, text: U[j].text },
        category: p.tag === "pronoun" ? (p.number === "pl" ? "pronoun_pl" : "pronoun_sg") : p.tag,
        reason: `Mechanical update (${MECHANICAL[p.tag]})`,
        glossary_id: null, uncertain: false, evidence: [], auto: true,
      });
    }
    changes.sort((x, y) => x.kjv.start - y.kjv.start);

    // C4: no archaic table forms left in the text
    for (const [j, t] of U.entries()) if (archaic.has(t.norm) && !(t.norm === "you" || t.norm === "your" || t.norm === "yours") && !isNounArt(U, j))
      fail("C4", v.id, `archaic form "${t.text}" remains (R1/R2/R10)`);
    for (const s of untabledLeft(v.pretag, al.aToB, U))
      warn("C4", v.id, `"${s}" is an old verb ending the tables do not cover; update it (R2), or say in notes why it stays`);

    // C3: pronoun marks from pretag number, through the alignment
    const marks: PronounMark[] = [];
    const marked = new Set<number>();
    const prons = v.pretag.filter((p) => p.tag === "pronoun" && p.mark && p.number);
    const inHunk = new Map<number, number>(); // kjv token -> hunk index
    hs.forEach((h, hi) => { for (let i = h.a[0]; i < h.a[1]; i++) inHunk.set(i, hi); });
    for (const p of prons) {
      const j = al.aToB[p.i];
      if (j >= 0 && YOU.has(U[j].norm)) { marks.push({ start: U[j].start, end: U[j].end, number: p.number! }); marked.add(j); }
    }
    const order = v.pretag.filter((p) => p.tag === "word_order");
    const commands = new Set(order.filter((p) => p.order === "command").map((p) => p.i + 1));
    hs.forEach((h, hi) => {
      const ps = prons.filter((p) => inHunk.get(p.i) === hi);
      const ys = [...Array(h.b[1] - h.b[0]).keys()].map((k) => h.b[0] + k).filter((j) => YOU.has(U[j].norm));
      const paired = pairPronouns(ps, ys, commands);
      const stretch = () => `"${M.slice(h.a[0], h.a[1]).map((t) => t.text).join(" ")}" -> "${U.slice(h.b[0], h.b[1]).map((t) => t.text).join(" ")}"`;
      if (!paired) { fail("C3", v.id, `pronoun count changed in ${stretch()} (G2)`); return; }
      for (const [p, j] of paired.pairs) { marks.push({ start: U[j].start, end: U[j].end, number: p.number! }); marked.add(j); }
      // A command that dropped its subject: the number rides on the verb ("Remember" with a plural mark).
      for (const p of paired.dropped) {
        const j = verbOf(p.i - 1, h);
        if (j < 0) fail("C3", v.id, `subject dropped with its verb in ${stretch()}; the number has nowhere to go (G2)`);
        else marks.push({ start: U[j].start, end: U[j].end, number: p.number! });
      }
    });
    // C12: inverted subjects left behind by the pronoun swap ("call you me")
    for (const s of invertedLeft(order.map((p) => ({ verb: p.i, pronoun: p.i + 1 })), al.aToB, U))
      fail("C12", v.id, `"${s}" keeps the KJV's inverted order; reorder it (R5)`);
    // C13: perfects formed with "be" left in ("is gone out")
    for (const s of bePerfectLeft(bePerfects(K), al.aToB, M, U))
      fail("C13", v.id, `"${s}" is a perfect formed with "be"; use "have" (R5)`);
    U.forEach((t, j) => { if (YOU.has(t.norm) && !marked.has(j)) fail("C3", v.id, `"${t.text}" at position ${t.start} has no number from the KJV (G2)`); });
    marks.sort((x, y) => x.start - y.start);

    // C5: locked terms untouched; escalate_only changes flagged
    for (const p of v.pretag.filter((p) => p.tag === "locked")) {
      const len = tokenize(p.text).length;
      for (let i = p.i; i < p.i + len; i++) {
        const j = al.aToB[i];
        if (j >= 0 && U[j].text === K[i].text) continue;
        const hi = inHunk.get(i);
        const bText = hi !== undefined ? U.slice(hs[hi].b[0], hs[hi].b[1]).map((t) => t.text) : [];
        if (!bText.includes(K[i].text)) fail("C5", v.id, `locked term "${K[i].text}" changed (R7)`);
      }
    }
    for (const p of v.pretag.filter((p) => p.tag === "escalate_only")) {
      const touched = ranges.filter((r) => r.a[0] <= p.i && p.i < r.a[1]);
      for (const r of touched) if (!askedAbout(r.c) && !followsRuling(r.c, glossary, v.id)) fail("C5", v.id, `change to escalate-only term "${p.text}" must set uncertain: true (R7)`);
    }

    // C6: glossary compliance. Entries for the same KJV word are its senses: the rendering needs to follow one of them.
    for (const group of glossaryGroups(v.pretag, glossary)) {
      const r = glossaryVerdict(group, v.id, text, (i) => al.aToB[i] >= 0);
      if (r) (r.hard ? fail : warn)("C6", v.id, r.detail);
    }

    // C8: italics carried through alignment or inherited by the replacing change
    const italics: Span[] = [];
    for (const s of v.italics) {
      const ti = K.map((t, i) => [t, i] as [Token, number]).filter(([t]) => t.start >= s.start && t.end <= s.end).map(([, i]) => i);
      if (ti.length === 0) continue;
      const allAligned = ti.every((i) => al.aToB[i] >= 0);
      if (allAligned) { italics.push({ start: U[al.aToB[ti[0]]].start, end: U[al.aToB[ti[ti.length - 1]]].end }); continue; }
      const r = ranges.find((r) => ti.every((i) => r.a[0] <= i && i < r.a[1]) || (r.a[0] >= ti[0] && r.a[1] <= ti[ti.length - 1] + 1));
      if (r && r.b[1] > r.b[0]) italics.push(spanOf(U, r.b));
      else if (!r) warn("C8", v.id, `italic words "${v.text.slice(s.start, s.end)}" partly changed; italics not carried`);
    }

    // C9: names and numbers
    K.forEach((t, i) => {
      if (!t.word) return;
      const sentenceStart = i === 0 || /[.?!:;]/.test(K[i - 1].text) || K[i - 1].text === "(";
      const isName = /^[A-Z]/.test(t.text) && !sentenceStart && !["I", "O"].includes(t.text) &&
        !v.pretag.some((p) => p.i === i && MECHANICAL[p.tag] && p.mandatory_update);
      const isNum = /^\d+$/.test(t.text) || NUMBER_WORDS.has(t.norm);
      if (!isName && !isNum) return;
      const j = al.aToB[i];
      if (j >= 0 && U[j].text === t.text) return;
      if (glossaryExempt(v, i, t.end, isNum, glossary)) return;
      const hi = inHunk.get(i);
      const bText = hi !== undefined ? U.slice(hs[hi].b[0], hs[hi].b[1]).map((x) => x.text) : [];
      if (!bText.includes(t.text)) fail("C9", v.id, `${isNum ? "number" : "name"} "${t.text}" changed`);
    });

    wordDelta += words(text) - words(v.text);
    lev += levenshtein(v.text, text);
    kjvLen += v.text.length;
    out.push({ id: v.id, text, pronoun_marks: marks, italics, changes });
  }

  const candidate: Candidate = {
    ...meta, verses: out, glossary_proposals: raw.glossary_proposals ?? [], notes: raw.notes ?? "", doubts: Array.isArray(raw.doubts) ? raw.doubts : [],
  };
  const report: CheckReport = {
    candidate_id: meta.id,
    passed: !results.some((r) => r.severity === "hard" && !r.passed),
    results,
    metrics: {
      change_count: out.reduce((s, v) => s + v.changes.length, 0), optional_change_count: optional,
      word_delta: wordDelta, chars_changed_ratio: kjvLen ? +(lev / kjvLen).toFixed(4) : 0,
    },
  };
  void agentChanges;
  return { candidate, report };
}

/** Raw form of the mechanical draft, as candidate M. */
export function mechanicalRaw(verses: PretaggedVerse[]): { verses: RawVerse[] } {
  return { verses: verses.map((v) => ({ id: v.id, text: v.mechanical.text, changes: [] })) };
}

/** Where a change's wording came from when a person, not a model, wrote it: a human's answer to an escalation. */
export const HUMAN = "human";
/** R7: a model may change an escalate-only term only by flagging it for a human; a human's own answer needs no flag. */
export const askedAbout = (c: Pick<Change, "uncertain" | "source">): boolean => c.uncertain || c.source === HUMAN;

/** A change that cites a human's ratified ruling and renders it: an escalate-only term already decided needs no new flag. */
function followsRuling(c: Pick<Change, "glossary_id" | "update">, glossary: Glossary, verseId: string): boolean {
  const e = c.glossary_id ? glossary.get(c.glossary_id) : undefined;
  return !!e && e.status === "ratified" && !!e.ratified_by && e.ratified_by !== "auto" && appliesIn(e, verseId) && changeKey("", e.update) === changeKey("", c.update.text);
}

/** Normalized (kjv, update) key, for checking that merged changes exist in some source. */
export function changeKey(kjv: string, update: string): string {
  const n = (s: string) => tokenize(s).map((t) => t.norm).join(" ");
  return `${n(kjv)}=>${n(update)}`;
}
