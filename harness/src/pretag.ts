// Stage 1: pretag tokens and build the mechanical draft (PIPELINE.md, stage 1).
import { tokenize, matchCase, replaceTokens, type Token } from "./text.js";
import type { Glossary } from "./glossary.js";
import type { SourceVerse, Span } from "./source.js";
import { bePerfects, inversions, ORDER_NOTE, PERFECT_NOTE, type InversionKind } from "./order.js";

export interface PretagItem {
  i: number; start: number; end: number; text: string;
  tag: "pronoun" | "verb_form" | "spelling" | "word_order" | "perfect" | "locked" | "escalate_only" | "glossary";
  number?: "sg" | "pl" | null; mark?: boolean; mandatory_update?: string | null; glossary_id?: string | null;
  /** word_order: whether the inversion is a question or a command, and what to do with it. */
  order?: InversionKind; note?: string;
}
export interface PronounMark { start: number; end: number; number: "sg" | "pl" }
export interface PretaggedVerse extends SourceVerse {
  tokens: Token[];
  pretag: PretagItem[];
  small_caps: Span[];
  mechanical: { text: string; pronoun_marks: PronounMark[] };
  warnings: string[];
}

export interface Tables {
  pronouns: { kjv: string; number: "sg" | "pl"; update: string; when?: string; mark?: boolean }[];
  verbs_second_singular: Record<string, string>;
  verbs_third_singular: Record<string, string>;
  /** R2: old past forms of the same verb ("spake"), ruled in step 4. */
  verbs_past?: Record<string, string>;
  suffix_stoplist: string[];
  /** R10: old spellings of the same word, one token each. */
  spellings?: Record<string, string>;
  articles?: { an_to_a_before: string[]; an_keeps_before_h: string[] };
}
export interface Locked {
  locked: { term: string; forms?: string[] }[];
  escalate_only: { term: string; verses?: string[] }[];
}

const THINE_STANDALONE_NEXT = new Set(["and", "or", "but", "is", "are", "was", "were", "be", "shall", "will", "o", "for", "in", "of", "to", "that", "which", "as"]);

function phraseHits(tokens: Token[], phrase: string): [number, number][] {
  const p = tokenize(phrase).map((t) => t.norm);
  const out: [number, number][] = [];
  for (let i = 0; i + p.length <= tokens.length; i++)
    if (p.every((w, k) => tokens[i + k].norm === w)) out.push([i, i + p.length]);
  return out;
}

/** R10: the modern spelling of the same word, from the table, and "a" for "an" before a sounded h ("an husband"). */
/** Words before "art" that make it the noun ("the art", "by art", "the apothecaries' art"), not "thou art". */
const ART_NOUN_AFTER = new Set(["the", "an", "by", "of", "his", "her", "their", "thy", "my", "’", "'"]);
export const isNounArt = (tokens: Token[], i: number) => tokens[i]!.norm === "art" && ART_NOUN_AFTER.has(tokens[i - 1]?.norm ?? "");

export function spellingOf(tokens: Token[], i: number, tables: Pick<Tables, "spellings" | "articles">): string | null {
  const t = tokens[i]!, a = tables.articles, next = tokens[i + 1];
  const s = tables.spellings?.[t.norm];
  if (s) return s;
  if (t.norm !== "an" || !a || !next?.word) return null;
  const sounded = next.norm.startsWith("h") && !a.an_keeps_before_h.includes(next.norm);
  return sounded || a.an_to_a_before.includes(next.norm) ? "a" : null;
}

export function pretagVerse(v: SourceVerse, tables: Tables, locked: Locked, glossary: Glossary): PretaggedVerse {
  const tokens = tokenize(v.text);
  const pretag: PretagItem[] = [];
  const warnings: string[] = [];
  const repl = new Map<number, string>();
  const stop = new Set(tables.suffix_stoplist.map((s) => s.toLowerCase()));
  const hasThou = tokens.some((t) => t.norm === "thou" || t.norm === "thee");
  const pron = new Map(tables.pronouns.map((p) => [p.kjv, p]));

  tokens.forEach((t, i) => {
    if (!t.word) return;
    // Pronouns
    if (pron.has(t.norm)) {
      let p = pron.get(t.norm)!;
      if (t.norm === "thine") {
        const next = tokens[i + 1];
        const standalone = !next || !next.word || THINE_STANDALONE_NEXT.has(next.norm);
        p = tables.pronouns.find((x) => x.kjv === "thine" && (standalone ? x.update === "yours" : x.update === "your")) ?? p;
      }
      pretag.push({ i, start: t.start, end: t.end, text: t.text, tag: "pronoun", number: p.number, mark: p.mark !== false, mandatory_update: p.update });
      if (p.update.toLowerCase() !== t.norm) repl.set(i, matchCase(t.text, p.update));
      return;
    }
    // Old spellings of the same word
    const sp = spellingOf(tokens, i, tables);
    if (sp) {
      pretag.push({ i, start: t.start, end: t.end, text: t.text, tag: "spelling", number: null, mandatory_update: sp });
      repl.set(i, matchCase(t.text, sp));
      return;
    }
    // Verb forms from tables. "the art of the apothecary", "graven by art": the noun stays.
    const vf = isNounArt(tokens, i) ? undefined : tables.verbs_second_singular[t.norm] ?? tables.verbs_third_singular[t.norm] ?? tables.verbs_past?.[t.norm];
    if (vf) {
      pretag.push({ i, start: t.start, end: t.end, text: t.text, tag: "verb_form", number: null, mandatory_update: vf });
      repl.set(i, matchCase(t.text, vf));
      return;
    }
    // Untabled -eth / -est forms: flag for the agents
    if (t.norm.length > 4 && !stop.has(t.norm) && !/^[A-Z]/.test(t.text.slice(1)) &&
        (t.norm.endsWith("eth") || (hasThou && (t.norm.endsWith("est") || t.norm.endsWith("edst"))))) {
      // Lowercase anywhere, or capitalised at a sentence start; a capital mid-sentence is a name (Mephibosheth).
      if (t.text[0] === t.text[0].toLowerCase() || i === 0 || /[.?!:;]/.test(tokens[i - 1]?.text ?? ""))
        pretag.push({ i, start: t.start, end: t.end, text: t.text, tag: "verb_form", number: null, mandatory_update: null });
    }
  });

  // Subject pronouns after their verb ("call ye me"): the swap alone leaves "call you me", so the translators reorder.
  for (const x of inversions(tokens))
    pretag.push({ i: x.verb, start: tokens[x.verb].start, end: tokens[x.pronoun].end, text: v.text.slice(tokens[x.verb].start, tokens[x.pronoun].end),
      tag: "word_order", mandatory_update: null, order: x.kind, note: ORDER_NOTE[x.kind] });
  // Perfects formed with "be" ("is gone out"): the translators use "have".
  for (const x of bePerfects(tokens))
    pretag.push({ i: x.be, start: tokens[x.be].start, end: tokens[x.participle].end, text: v.text.slice(tokens[x.be].start, tokens[x.participle].end),
      tag: "perfect", mandatory_update: null, note: PERFECT_NOTE });

  for (const l of locked.locked) for (const f of [l.term, ...(l.forms ?? [])])
    for (const [a, b] of phraseHits(tokens, f)) {
      // Locked terms are case-sensitive for divine names (LORD vs Lord vs lord)
      if (f === f.toUpperCase() && tokens.slice(a, b).some((t) => t.text !== t.text.toUpperCase())) continue;
      pretag.push({ i: a, start: tokens[a].start, end: tokens[b - 1].end, text: v.text.slice(tokens[a].start, tokens[b - 1].end), tag: "locked" });
    }
  for (const e of locked.escalate_only) {
    if (e.verses && !e.verses.includes(v.id)) continue;
    for (const [a, b] of phraseHits(tokens, e.term))
      pretag.push({ i: a, start: tokens[a].start, end: tokens[b - 1].end, text: v.text.slice(tokens[a].start, tokens[b - 1].end), tag: "escalate_only" });
  }
  for (const g of glossary.relevant([v]))
    for (const f of glossary.formsOf(g))
      for (const [a, b] of phraseHits(tokens, f)) {
        if (g.exceptions?.includes(v.id)) continue;
        pretag.push({ i: a, start: tokens[a].start, end: tokens[b - 1].end, text: v.text.slice(tokens[a].start, tokens[b - 1].end), tag: "glossary", glossary_id: g.id });
      }

  const small_caps: Span[] = tokens.filter((t) => t.text === "LORD" || t.text === "GOD").map((t) => ({ start: t.start, end: t.end }));

  const mechText = replaceTokens(v.text, tokens, repl);
  const mechTokens = tokenize(mechText);
  if (mechTokens.length !== tokens.length) warnings.push("mechanical draft changed token count; check tables");
  const pronoun_marks: PronounMark[] = pretag
    .filter((p) => p.tag === "pronoun" && p.mark && p.number)
    .map((p) => ({ start: mechTokens[p.i].start, end: mechTokens[p.i].end, number: p.number! }));

  return { ...v, tokens, pretag, small_caps, mechanical: { text: mechText, pronoun_marks }, warnings };
}

/** C11: compare KJV pronoun number counts with Greek second-person morphology. Warning only. */
export function c11(v: PretaggedVerse, counts: { sg: number; pl: number } | null): string | null {
  if (!counts) return null;
  const sg = v.pretag.filter((p) => p.tag === "pronoun" && p.number === "sg").length;
  const pl = v.pretag.filter((p) => p.tag === "pronoun" && p.number === "pl").length;
  if ((sg > 0 && counts.sg === 0 && counts.pl > 0) || (pl > 0 && counts.pl === 0 && counts.sg > 0))
    return `C11: KJV pronouns sg=${sg} pl=${pl}, Greek 2nd person sg=${counts.sg} pl=${counts.pl}`;
  return null;
}
