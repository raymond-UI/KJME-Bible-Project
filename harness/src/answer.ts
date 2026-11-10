// A human's answer to an escalation, one disputed word at a time. The provisional text already holds every
// disputed word at the KJV wording and keeps the edits nobody disputed, so an answer only rewrites the disputed
// words in it: the rest of the passage stays as the run left it, whichever draft each edit came from.
import { align, locate, matchCase, tokenize } from "./text.js";
import { HUMAN, type CandVerse, type Change, type RawChange, type RawVerse } from "./checks.js";
import { norm, rawChange, touches, type Disputed } from "./hold.js";

/** The wording a human chose for one disputed KJV span. `wording` null keeps the span as it is. */
export interface Answer { verse_id: string; kjv: string; wording: string | null; category?: string }

/** Where a KJV span sits in a draft that left it unchanged, as character offsets; null if the draft changed it. */
export function place(kjvText: string, draft: string, span: string): { start: number; end: number } | null {
  const K = tokenize(kjvText), D = tokenize(draft);
  const r = locate(K, span);
  if (!r) return null;
  const js = align(K, D).aToB.slice(r[0], r[1]);
  if (js.some((j, i) => j < 0 || (i > 0 && j !== js[i - 1]! + 1))) return null;
  return { start: D[js[0]!]!.start, end: D[js[js.length - 1]!]!.end };
}

/** The draft split around one unchanged KJV span, with the span replaced: [before, wording, after]. Null if the span is gone. */
export function split(kjvText: string, draft: string, span: string, wording?: string): Parts | null {
  const p = place(kjvText, draft, span);
  if (!p) return null;
  const kept = draft.slice(p.start, p.end);
  return [draft.slice(0, p.start), wording === undefined ? kept : matchCase(kept, wording), draft.slice(p.end)];
}
export type Parts = [string, string, string];

/** The draft with one unchanged KJV span replaced, or null if the span is not there as the KJV has it. */
export function substitute(kjvText: string, draft: string, span: string, wording: string): string | null {
  return split(kjvText, draft, span, wording)?.join("") ?? null;
}

/** The provisional verses with the answers written in. Errors name answers whose span the draft no longer has. */
export function applyAnswers(prov: CandVerse[], kjv: Map<string, string>, answers: Answer[], by: string): { verses: RawVerse[]; errors: string[] } {
  const errors: string[] = [];
  const verses = prov.map((v) => {
    let text = v.text;
    const changes: RawChange[] = v.changes.filter((c) => !c.auto).map(rawChange);
    for (const a of answers.filter((x) => x.verse_id === v.id && x.wording !== null)) {
      const next = substitute(kjv.get(v.id) ?? "", text, a.kjv, a.wording!);
      if (next === null) { errors.push(`${v.id}: "${a.kjv}" is not in the provisional text as the KJV has it`); continue; }
      text = next;
      changes.push({ kjv: a.kjv, update: a.wording!, category: a.category ?? "shifted_meaning", reason: `Decided by ${by}.`, source: HUMAN });
    }
    return { id: v.id, text, changes };
  });
  const unknown = answers.filter((a) => !prov.some((v) => v.id === a.verse_id));
  for (const a of unknown) errors.push(`${a.verse_id} is not in this passage`);
  return { verses, errors };
}

// ---------- the choices a human is shown ----------

/** One way to answer a disputed span, with who backs it and the verse as it would read. */
export interface Choice {
  kjv: string; wording: string | null; category?: string; from: string[]; recommended: boolean;
  objections: { reviewer: string; note: string }[];
  /** The verse as it would read, split around the span: [before, the span's wording, after]. */
  parts: Parts;
}
/** A reviewer's comment on one change in one candidate. */
export interface Comment { reviewer: string; candidate: string; change_id: string; verdict: string; alternative_text?: string | null; reason?: string }
export interface Drafted { id: string; author: string; verse?: CandVerse }

const short = (s: string) => s.replace(/^translator-|^reviewer-(meaning-)?/, "");
const MAX_ALT_WORDS = 6;

/** The change a draft makes to a disputed span, if any. */
const changeFor = (v: CandVerse | undefined, d: Disputed): Change | undefined =>
  v?.changes.find((c) => !c.auto && touches(c, d.kjv));

class Choices {
  readonly list: Choice[] = [];
  constructor(private kjvText: string, private prov: string, d: Disputed) {
    this.list.push({ kjv: d.kjv, wording: null, from: [], recommended: false, objections: [], parts: split(kjvText, prov, d.kjv) ?? [prov, "", ""] });
  }
  get keep(): Choice { return this.list[0]!; }
  /** The choice for this wording, made on first use. A wording equal to the KJV span is the keep choice. */
  of(kjv: string, wording: string, category?: string): Choice {
    if (norm(wording) === norm(kjv)) return this.keep;
    const hit = this.list.find((c) => c.wording !== null && norm(c.kjv) === norm(kjv) && norm(c.wording) === norm(wording));
    if (hit) return hit;
    const parts = split(this.kjvText, this.prov, kjv, wording) ?? [this.prov, "", ""];
    const c: Choice = { kjv, wording, category, from: [], recommended: false, objections: [], parts };
    this.list.push(c);
    return c;
  }
}
const backs = (c: Choice, who: string) => { if (!c.from.includes(who)) c.from.push(who); };

/** A reviewer's comment on a change: an objection to its wording, and a short alternative becomes its own choice. */
function comment(cs: Choices, ch: Choice, change: Change, x: Comment) {
  const who = short(x.reviewer), alt = x.alternative_text?.trim();
  if (x.verdict === "disagree" && x.reason && !ch.objections.some((o) => o.reviewer === who)) ch.objections.push({ reviewer: who, note: x.reason });
  if (alt && alt.split(/\s+/).length <= MAX_ALT_WORDS && norm(alt) !== norm(change.update.text)) backs(cs.of(change.kjv.text, alt, change.category), who);
}

/** Every distinct answer to one disputed span: keep it, each translator's wording, and reviewers' short alternatives. */
export function choicesFor(d: Disputed, kjvText: string, prov: CandVerse | undefined, drafts: Drafted[], comments: Comment[], recommended: string | null): Choice[] {
  const cs = new Choices(kjvText, prov?.text ?? kjvText, d);
  for (const x of drafts) {
    const change = changeFor(x.verse, d);
    const ch = change ? cs.of(change.kjv.text, change.update.text, change.category) : cs.keep;
    if (x.author !== "mechanical") backs(ch, short(x.author));
    if (x.id === recommended) ch.recommended = true;
    if (change) for (const c of comments.filter((y) => y.candidate === x.id && y.change_id === change.id)) comment(cs, ch, change, c);
  }
  const rank = (c: Choice) => (c.recommended ? 1000 : 0) + (c.wording === null ? 100 : 0) + c.from.length;
  return cs.list.sort((a, b) => rank(b) - rank(a));
}

/** Which choice a decided passage took: the winning draft's wording for the span, added if no choice had it. */
export function chosenIndex(choices: Choice[], winner: CandVerse | undefined, d: Disputed): number {
  if (!winner) return -1;
  const change = changeFor(winner, d);
  if (!change) return choices.findIndex((c) => c.wording === null);
  const i = choices.findIndex((c) => c.wording !== null && norm(c.wording) === norm(change.update.text));
  if (i >= 0) return i;
  const u = change.update, t = winner.text;
  choices.push({ kjv: change.kjv.text, wording: u.text, category: change.category, from: [], recommended: false, objections: [], parts: [t.slice(0, u.start), t.slice(u.start, u.end), t.slice(u.end)] });
  return choices.length - 1;
}
