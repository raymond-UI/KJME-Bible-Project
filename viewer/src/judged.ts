// The blind judge's pre-answers, kept pure so they can be tested without a browser. The judge answers every open
// item first; the person sees its answer, its reason and how sure it is, and rules. A judged answer is never saved
// unless the person uses it, one card at a time or in bulk on the pile where the judge is sure and agrees.
import { answerFor, type Answer, type Pick } from "./answers";
import type { DecisionItem, ProposalItem, WordItem } from "./model";
import type { GlossaryProposal, GlossaryRuling, Judged, PassageDecision, Pile, Question, WordQuestion } from "./types";
import { pickKey, wordAnswers, type WordPicks } from "./words";

export const PILES: [Pile, string, string][] = [
  ["confirm", "Judge agrees", "Sure and agrees with the translators. Spot check a few, then confirm the rest."],
  ["look", "Judge disagrees", "Sure, but not what the translators did. A quick look each."],
  ["review", "Judge unsure", "Read these properly."],
];

/** A card in the decisions list: a held passage, a doubted word, or a form's proposed glossary entries. */
export type Call = { key: string; d: PassageDecision } | { key: string; w: WordQuestion } | { key: string; g: GlossaryProposal };
/** A card whose answer is wordings, saved through the run: a held passage or a doubted word. */
type Worded = DecisionItem | WordItem;
export const isWord = (c: Call): c is WordItem => "w" in c;
export const isProp = (c: Call): c is ProposalItem => "g" in c;
export const judgeOf = (c: Call): Judged<unknown> | null | undefined => (isWord(c) ? c.w.judge : isProp(c) ? c.g.judge : c.d.judge);
// A ruled proposal leaves the export, so every proposal card is open.
const isOpen = (c: Call) => isProp(c) || (isWord(c) ? c.w.status : c.d.status) !== "resolved";

/** Open cards by the judge's pile, then open cards it has not judged, then decided ones. */
export function piled(decs: DecisionItem[], words: WordItem[], props: ProposalItem[] = []): { pile: Pile | "unjudged" | "done"; calls: Call[] }[] {
  const all: Call[] = [...decs, ...words, ...props];
  const at = (p: Pile | "unjudged" | "done") => all.filter((c) =>
    p === "done" ? !isOpen(c) : isOpen(c) && (p === "unjudged" ? !judgeOf(c) : judgeOf(c)?.pile === p));
  return (["confirm", "look", "review", "unjudged", "done"] as const).map((pile) => ({ pile, calls: at(pile) })).filter((x) => x.calls.length);
}

/** The judge's word answer as the card's picks, per verse. */
export function judgeWordPicks(w: WordQuestion): WordPicks {
  const out: WordPicks = {};
  for (const a of w.judge?.answer ?? []) out[pickKey(a.verse_id, a.kjv)] = a.wording;
  return out;
}

/** The judge's pick for a held question: the listed choice with its wording, else its own wording. */
export function judgeHeldPick(d: PassageDecision, q: Question): Pick | null {
  const a = d.judge?.answer.find((x) => x.verse_id === q.verse && x.kjv === q.kjv);
  if (!a) return null;
  const i = a.choice === null ? -1 : q.choices.findIndex((c) => c.wording === a.wording);
  if (i >= 0) return { i };
  return a.wording ? { other: a.wording } : null;
}

/** The judge's rulings on a form's proposals, or null when it would not rule on one of them. */
export function judgeRulings(g: GlossaryProposal): GlossaryRuling[] | null {
  const out = g.entries.map((e) => {
    const r = g.judge?.answer.find((x) => x.id === e.id);
    if (!r || r.verdict === "review") return null;
    if (r.verdict !== "narrow") return { id: e.id, verdict: r.verdict };
    return r.applies_when?.trim() ? { id: e.id, verdict: r.verdict, applies_when: r.applies_when.trim() } : null;
  });
  return out.every(Boolean) ? (out as GlossaryRuling[]) : null;
}

/** Whether the judge gave a complete answer the person could use as it stands. */
export const judgeReady = (c: Call): boolean => (isProp(c) ? !!judgeRulings(c.g) : !!judgeAnswers(c));

/** What saving the judge's answer sends, or null when it leaves something unanswered. */
export function judgeAnswers(c: Worded): Answer[] | null {
  if (isWord(c)) return c.w.judge ? wordAnswers(c.w, judgeWordPicks(c.w)) : null;
  const d = c.d, out = d.questions.map((q) => { const p = judgeHeldPick(d, q); return p && answerFor(q, p); });
  return d.judge && out.every(Boolean) ? (out as Answer[]) : null;
}

const said = (a: Answer) => (a.wording === null ? `keep “${a.kjv}”` : `“${a.kjv}” → “${a.wording}”`);

const VERB = { approve: "Approve", reject: "Reject", narrow: "Narrow" } as const;

/** The judge's rulings in a line, one per proposed entry. */
function rulingSummary(g: GlossaryProposal): string {
  const list = judgeRulings(g);
  if (!list) return "No complete answer";
  return list.map((r) => {
    const e = g.entries.find((x) => x.id === r.id)!;
    return `${VERB[r.verdict]} “${g.kjv_form}” → “${e.update}”${r.applies_when ? `: ${r.applies_when}` : ""}`;
  }).join("; ");
}

/** The judge's answer in a line: "Keep everywhere", or each distinct answer with where it applies. */
export function judgeSummary(c: Call): string {
  if (isProp(c)) return rulingSummary(c.g);
  const list = judgeAnswers(c);
  if (!list) return "No complete answer";
  if (list.every((a) => a.wording === null)) return isWord(c) ? "Keep everywhere" : "Keep the KJV words";
  const by = new Map<string, string[]>();
  for (const a of list) by.set(said(a), [...(by.get(said(a)) ?? []), a.verse_id.split(".").slice(1).join(":")]);
  return [...by].map(([s, refs]) => (by.size > 1 || !isWord(c) ? `${s} (${refs.join(", ")})` : `${s} everywhere`)).join("; ");
}

export const sureness = (j: Judged<unknown>) => `${Math.round(j.confidence * 100)}% sure`;
