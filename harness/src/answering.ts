// The judge's pre-answers for the review round: a proposed answer, a reason and a confidence for each thing a
// person must rule on (a doubted word, a held batch, a glossary proposal, a consistency drift group). The judge is
// not told who proposed what or what the pipeline recommended; whether it agrees is worked out afterwards, so the
// person can confirm the sure agreements in bulk, look quickly at the sure disagreements, and review the rest.
// The person still rules on every item: these answers are pre-filled, never applied.

export type Kind = "word" | "held" | "glossary" | "drift";
export const KINDS: Kind[] = ["word", "held", "glossary", "drift"];

/** Lookups shown to the judge for one item: dictionary entries per word, and the original text per verse. */
export interface Evidence { dictionary: string[]; original: string[] }

/** One verse as the judge sees it: the KJV, and the text as it now reads when there is one. */
export interface JVerse { id: string; ref: string; kjv: string; text?: string }

export interface WordItem { kind: "word"; id: string; forms: string[]; question: string; verses: (JVerse & { form: string })[] }
interface HeldChoice { wording: string | null; reads: string }
export interface HeldItem {
  kind: "held"; id: string; why: string; verses: JVerse[];
  questions: { verse: string; ref: string; kjv: string; choices: HeldChoice[]; recommended: number }[];
}
export interface Proposal { id: string; sense: string; update: string; applies_when?: string; not_when?: string; examples: string[] }
export interface GlossaryItem {
  kind: "glossary"; id: string; kjv_form: string; entries: Proposal[];
  existing: { id: string; sense: string; update: string; status: string }[];
}
export interface DriftItem {
  kind: "drift"; id: string; kjv_form: string; total: number; verses: (JVerse & { changed: string | null })[];
  /** The verses the consistency pass patched (none when it found no drift), and what it patched them to. */
  patched: Record<string, string | null>;
}
export type Item = WordItem | HeldItem | GlossaryItem | DriftItem;

/** A judge's answer. `answer` is kind-specific; `agrees` compares it with what the pipeline did or proposed. */
export interface PreAnswer {
  kind: Kind; item: string; answer: any; reason: string; rule: string | null; confidence: number; agrees: boolean; sure: boolean;
  cost: number; model: string; at: string;
  /** For a glossary form: the proposals as the judge saw them (glossarySig), so a later change asks again. */
  sig?: string;
}

/** A glossary form's proposals as the judge is shown them: ids, renderings, senses and conditions. */
export const glossarySig = (g: GlossaryItem) =>
  String(Bun.hash(JSON.stringify(g.entries.map((e) => [e.id, e.update, e.sense, e.applies_when ?? null, e.not_when ?? null]))));

/** Whether an answer still answers its item: a glossary form's answer must be for its proposals as they read now. */
/** What an answer records of the item as asked: a glossary form's sig, nothing for the rest. */
export const sigOf = (it: Item): { sig?: string } => (it.kind === "glossary" ? { sig: glossarySig(it) } : {});

export function answerFits(it: Item, a: PreAnswer): boolean {
  if (a.kind !== it.kind || a.item !== it.id) return false;
  if (it.kind !== "glossary") return true;
  return a.sig === glossarySig(it);
}

/** Where the judge's answers on a shared glossary live: beside the glossary, so every book sharing it shows them. */
export const glossaryJudgePath = (glossaryPath: string) => glossaryPath.replace(/\.json$/, "") + ".judge.jsonl";

/** A run's own answers with the shared glossary's answers added; the run's own come last, so they win. */
export const withGlossaryAnswers = (own: PreAnswer[], shared: PreAnswer[]) => [...shared.filter((a) => a.kind === "glossary"), ...own];

/** Confidence at or above this is "sure". */
export const SURE = 0.8;
export type Pile = "confirm" | "look" | "review";
/** Sure and agrees: confirm in bulk after a spot check. Sure and disagrees: a quick look. Unsure: a real review. */
export const pileOf = (a: Pick<PreAnswer, "sure" | "agrees">): Pile => (!a.sure ? "review" : a.agrees ? "confirm" : "look");

const line = (v: JVerse, n?: number) => `${n === undefined ? "" : `[${n}] `}${v.ref}\n  KJV: ${v.kjv}${v.text ? `\n  Now: ${v.text}` : ""}`;
const lookups = (e: Evidence) =>
  `<lookups>\n${e.dictionary.length ? e.dictionary.join("\n") : "(no dictionary entry)"}\n\n${e.original.join("\n\n")}\n</lookups>`;
const tail = `"reason": "two sentences at most, citing verses as chapter:verse and choices by their wording, never by number", "rule": "the one-line rule your answer follows, which could decide other cases like it, or null", "confidence": 0.0-1.0 (how sure you are a careful editor would rule the same; under ${SURE} means a person should look closely)`;
const keepOr = (w: string | null, kjv: string) => (w === null ? `keep "${kjv}"` : `"${w}"`);

function wordPrompt(w: WordItem, e: Evidence): string {
  return `A translator kept ${w.forms.map((f) => `"${f}"`).join(", ")} but doubted it: ${w.question}

For every verse, keep the KJV word or give the word or words to put in its place. Keep it when a modern reader understands it correctly; change it only when it is no longer understood or would be misread. The same word may need different answers where its sense differs.

<verses>
${w.verses.map((v, i) => `${line(v, i + 1)}\n  Word: "${v.form}"`).join("\n")}
</verses>

${lookups(e)}

Reply with JSON only:
{"verses":[{"n":1,"wording":null to keep, or the replacement}], ${tail}}`;
}

function heldPrompt(h: HeldItem, e: Evidence): string {
  return `A passage was held because the editors disagreed: ${h.why}

For each question, pick the reading that best keeps the KJV's meaning for a modern reader, or write a better wording for the words in question.

<passage>
${h.verses.map((v) => line(v)).join("\n")}
</passage>

<questions>
${h.questions.map((q, i) => `Q${i + 1} ${q.ref} "${q.kjv}":\n${q.choices.map((c, j) => `  ${j + 1}. ${keepOr(c.wording, q.kjv)}: ${c.reads}`).join("\n")}`).join("\n")}
</questions>

${lookups(e)}

Reply with JSON only:
{"questions":[{"n":1,"choice":1, "wording":"only when no choice fits: your wording, with choice null"}], ${tail}}`;
}

function glossaryPrompt(g: GlossaryItem, e: Evidence): string {
  return `Proposed glossary entries for "${g.kjv_form}". An approved entry makes every later passage render this sense this way, so a wrong or too-wide entry spreads.

<proposed>
${g.entries.map((x, i) => `[${i + 1}] sense "${x.sense}" -> ${x.update === "KEEP" ? "keep the KJV word" : `"${x.update}"`}\n  applies when: ${x.applies_when ?? "(not said)"}\n  not when: ${x.not_when ?? "(not said)"}\n  seen in: ${x.examples.join(", ") || "(none)"}`).join("\n")}
</proposed>

<already_in_glossary>
${g.existing.map((x) => `${x.status}: "${x.sense}" -> ${x.update}`).join("\n") || "(none)"}
</already_in_glossary>

${lookups(e)}

For each proposed entry: approve it; reject it (wrong rendering, not needed, or it repeats an entry already in the glossary); or narrow it (right rendering, but "applies when" is too wide: give the narrower condition).

Reply with JSON only:
{"entries":[{"n":1,"verdict":"approve|reject|narrow","applies_when":"only for narrow"}], ${tail}}`;
}

function driftPrompt(d: DriftItem, e: Evidence): string {
  return `"${d.kjv_form}" is rendered more than one way in ${d.total} verses; a sample of each rendering follows. Decide whether the difference is right (different senses) or drift (one sense rendered two ways), and give the wording each verse should have for "${d.kjv_form}".

<verses>
${d.verses.map((v, i) => `${line(v, i + 1)}\n  "${d.kjv_form}" is now: ${v.changed === null ? "kept" : `"${v.changed}"`}`).join("\n")}
</verses>

${lookups(e)}

Reply with JSON only:
{"verdict":"right|drift", "verses":[{"n":1,"wording":null to keep the KJV word, or the wording}], ${tail}}`;
}

export function promptFor(it: Item, e: Evidence): string {
  switch (it.kind) {
    case "word": return wordPrompt(it, e);
    case "held": return heldPrompt(it, e);
    case "glossary": return glossaryPrompt(it, e);
    case "drift": return driftPrompt(it, e);
  }
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The reply's list under `key`, by its 1-based "n". */
const numbered = (json: any, key: string) => new Map<number, any>((Array.isArray(json?.[key]) ? json[key] : []).map((x: any, i: number) => [Number(x?.n ?? i + 1), x]));
/** A wording, or null when it keeps the KJV word. */
const wordingOf = (x: any, kjv: string): string | null => (x?.wording && norm(x.wording) !== norm(kjv) ? String(x.wording).trim() : null);
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** The judge's answer in the shape the viewer pre-fills, and whether it matches what the pipeline did. */
export function readAnswer(it: Item, json: any): { answer: any; agrees: boolean } {
  switch (it.kind) {
    case "word": {
      const m = numbered(json, "verses");
      const answer = it.verses.map((v, i) => ({ verse_id: v.id, kjv: v.form, wording: wordingOf(m.get(i + 1), v.form) }));
      return { answer, agrees: answer.every((a) => a.wording === null) };
    }
    case "held": {
      const m = numbered(json, "questions");
      const answer = it.questions.map((q, i) => {
        const x = m.get(i + 1), c = Number(x?.choice);
        return c >= 1 && c <= q.choices.length
          ? { verse_id: q.verse, kjv: q.kjv, choice: c - 1, wording: q.choices[c - 1]!.wording }
          : { verse_id: q.verse, kjv: q.kjv, choice: null, wording: wordingOf(x, q.kjv) };
      });
      return { answer, agrees: answer.every((a, i) => a.choice === it.questions[i]!.recommended) };
    }
    case "glossary": {
      const m = numbered(json, "entries");
      const answer = it.entries.map((x, i) => {
        const r = m.get(i + 1), verdict = ["approve", "reject", "narrow"].includes(r?.verdict) ? r.verdict : "review";
        return { id: x.id, verdict, ...(verdict === "narrow" && r?.applies_when ? { applies_when: String(r.applies_when) } : {}) };
      });
      return { answer, agrees: answer.every((a) => a.verdict === "approve") };
    }
    case "drift": {
      const m = numbered(json, "verses");
      const verses = it.verses.map((v, i) => ({ verse_id: v.id, wording: wordingOf(m.get(i + 1), it.kjv_form) }));
      // The verses the judge would change from how they read now; it agrees when they are the ones the pass patched.
      const changes = verses.filter((v, i) => norm(v.wording ?? it.kjv_form) !== norm(it.verses[i]!.changed ?? it.kjv_form)).map((v) => v.verse_id);
      const patched = it.verses.map((v) => v.id).filter((id) => id in it.patched);
      return { answer: { verdict: json?.verdict === "drift" ? "drift" : "right", verses, changes }, agrees: sameSet(changes, patched) };
    }
  }
}

/** A reply's confidence, clamped to 0..1; anything unreadable counts as unsure. */
export const confidenceOf = (json: any): number => {
  const c = Number(json?.confidence);
  return Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0;
};

// ---------- the items, from the run's viewer data, the shared glossary and the consistency record ----------

const shortRef = (id: string) => id.split(".").slice(1).join(":");
const kjvOf = (source: Map<string, { text: string }>, id: string) => source.get(id)?.text ?? "";

/** Open doubted words (viewer `words`). */
export function wordItems(words: any[], source: Map<string, { text: string }>): WordItem[] {
  return words.filter((w) => w.status === "open").map((w) => ({
    kind: "word", id: w.id, forms: w.forms,
    question: [...new Set<string>(w.verses.map((v: any) => String(v.question ?? "").replace(/\s*\((?:also|changed|a reviewer|glossary)[^)]*\)\s*$/, "")).filter(Boolean))].slice(0, 2).join(" / "),
    verses: w.verses.map((v: any) => ({ id: v.verse, ref: v.ref, kjv: kjvOf(source, v.verse), text: v.parts.join(""), form: v.kjv })),
  }));
}

/** Open held batches (viewer `decisions`). The judge sees each choice's reading, not who proposed it or which is recommended. */
export function heldItems(decisions: any[], source: Map<string, { text: string }>): HeldItem[] {
  return decisions.filter((d) => d.status === "open").map((d) => ({
    kind: "held", id: d.batch, why: d.question,
    verses: d.verses.map((id: string) => ({ id, ref: shortRef(id), kjv: kjvOf(source, id) })),
    questions: d.questions.map((q: any) => ({
      verse: q.verse, ref: q.ref, kjv: q.kjv, recommended: q.choices.findIndex((c: any) => c.recommended),
      choices: q.choices.map((c: any) => ({ wording: c.wording, reads: c.parts.join("") })),
    })),
  }));
}

/** Proposed glossary entries, one item per KJV form, with what the glossary already holds for that form. */
export function glossaryItems(entries: any[]): GlossaryItem[] {
  const by = new Map<string, any[]>();
  for (const e of entries) by.set(e.kjv_form.toLowerCase(), [...(by.get(e.kjv_form.toLowerCase()) ?? []), e]);
  return [...by].filter(([, es]) => es.some((e) => e.status === "proposed")).map(([form, es]) => ({
    kind: "glossary", id: `G-${form.replace(/\s+/g, "-")}`, kjv_form: form,
    entries: es.filter((e) => e.status === "proposed").map((e) => ({ id: e.id, sense: e.sense, update: e.update, applies_when: e.applies_when, not_when: e.not_when, examples: e.examples ?? [] })),
    existing: es.filter((e) => e.status !== "proposed").map((e) => ({ id: e.id, sense: e.sense, update: e.update, status: e.status })),
  }));
}

const has = (text: string, form: string) => new RegExp(`\\b${form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text);
/** What a verse renders the form as now: the change that covers it, or null when it is kept. */
const renderingOf = (v: any, form: string): string | null => (v.changes ?? []).find((c: any) => has(c.kjv, form))?.update ?? null;

/** A consistency drift group, sampled: every patched verse, and up to `per` verses of each rendering. */
export function driftItem(rec: any, per = 4, cap = 16): DriftItem {
  const g = rec.group, form = g.kjv_form;
  const patches: any[] = rec.result?.patches ?? [];
  const patched = Object.fromEntries(patches.map((p) => [p.verse_id, renderingOf(p, form)]));
  const seen = new Map<string, number>();
  const verses = g.verses.filter((v: any) => {
    if (v.verse_id in patched) return true;
    const k = norm(renderingOf(v, form) ?? "");
    seen.set(k, (seen.get(k) ?? 0) + 1);
    return seen.get(k)! <= per;
  }).slice(0, cap);
  return {
    kind: "drift", id: g.id, kjv_form: form, total: g.verses_total ?? g.verses.length, patched,
    verses: verses.map((v: any) => ({ id: v.verse_id, ref: shortRef(v.verse_id), kjv: v.kjv_text, text: v.accepted_text, changed: renderingOf(v, form) })),
  };
}

/** Verse ids worth the original text for an item, at most `n`. */
export function versesOf(it: Item, n = 6): string[] {
  const ids = it.kind === "glossary" ? it.entries.flatMap((e) => e.examples) : it.kind === "held" ? it.questions.map((q) => q.verse) : it.verses.map((v) => v.id);
  return [...new Set(ids)].slice(0, n);
}

/** Headwords worth a dictionary lookup for an item. */
export function headwordsOf(it: Item): string[] {
  const ws = it.kind === "word" ? it.forms : it.kind === "held" ? it.questions.map((q) => q.kjv) : [it.kjv_form];
  return [...new Set(ws.map((w) => w.toLowerCase()))];
}
