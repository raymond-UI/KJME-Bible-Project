// The blind judge's pre-answers, kept pure so they can be tested without a browser. The judge answers every open
// item first; the person sees its answer, its reason and how sure it is, and rules. A judged answer is never saved
// unless the person uses it, one card at a time or in bulk on the pile where the judge is sure and agrees.
import { answerFor, type Answer, type Pick } from "./answers";
import type { DecisionItem, DriftItem, ProposalItem, WordItem } from "./model";
import type { DriftAnswer, DriftGroup, GlossaryProposal, GlossaryRuling, Judged, PassageDecision, Pile, Question, WordQuestion } from "./types";
import { pickKey, wordAnswers, type WordPicks } from "./words";

export const PILES: [Pile, string, string][] = [
  ["confirm", "Judge agrees", "Sure and agrees with the translators. Spot check a few, then confirm the rest."],
  ["look", "Judge disagrees", "Sure, but not what the translators did. A quick look each."],
  ["review", "Judge unsure", "Read these properly."],
];

/** A card in the decisions list: a held passage, a doubted word, or a form's proposed glossary entries. */
export type Call = { key: string; d: PassageDecision } | { key: string; w: WordQuestion } | { key: string; g: GlossaryProposal } | { key: string; f: DriftGroup };
/** A card whose answer is wordings, saved through the run: a held passage or a doubted word. */
type Worded = DecisionItem | WordItem;
export const isWord = (c: Call): c is WordItem => "w" in c;
export const isProp = (c: Call): c is ProposalItem => "g" in c;
export const isDrift = (c: Call): c is DriftItem => "f" in c;
/** The item a card holds, whatever its kind: its status and the judge's answer. */
const itemOf = (c: Call): { status?: string; judge?: Judged<unknown> | null } => ("w" in c ? c.w : "g" in c ? c.g : "f" in c ? c.f : c.d);
export const judgeOf = (c: Call): Judged<unknown> | null | undefined => itemOf(c).judge;
// A ruled proposal leaves the export, so a proposal has no status and is always open.
const isOpen = (c: Call) => itemOf(c).status !== "resolved";

/** Open cards by the judge's pile, then open cards it has not judged, then decided ones. */
export function piled(decs: DecisionItem[], words: WordItem[], props: ProposalItem[] = [], drifts: DriftItem[] = []): { pile: Pile | "unjudged" | "done"; calls: Call[] }[] {
  const all: Call[] = [...decs, ...words, ...props, ...drifts];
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

/** The judge's ruling on one proposed entry, or null when it gave none it could stand behind. */
export function entryRuling(g: GlossaryProposal, id: string): GlossaryRuling | null {
  const r = g.judge?.answer.find((x) => x.id === id);
  if (!r || r.verdict === "review") return null;
  if (r.verdict !== "narrow") return { id, verdict: r.verdict };
  return r.applies_when?.trim() ? { id, verdict: r.verdict, applies_when: r.applies_when.trim() } : null;
}

/** The judge's rulings on a form's proposals, or null when it would not rule on one of them. */
export function judgeRulings(g: GlossaryProposal): GlossaryRuling[] | null {
  const out = g.entries.map((e) => entryRuling(g, e.id));
  return out.every(Boolean) ? (out as GlossaryRuling[]) : null;
}

/** The judge's wording for every verse a drift group shows, or null when it skipped one. */
export function judgeDrift(f: DriftGroup): DriftAnswer[] | null {
  const out = f.verses.map((v) => f.judge?.answer.verses.find((a) => a.verse_id === v.id));
  return out.every(Boolean) ? (out as DriftAnswer[]) : null;
}

/** Whether the judge gave a complete answer the person could use as it stands. */
export const judgeReady = (c: Call): boolean => (isProp(c) ? !!judgeRulings(c.g) : isDrift(c) ? !!judgeDrift(c.f) : !!judgeAnswers(c));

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
  if (!list) {
    const n = g.entries.filter((e) => entryRuling(g, e.id)).length;
    return n ? `Ruled on ${n} of ${g.entries.length}; rule the rest yourself` : "Did not rule on these entries";
  }
  return list.map((r) => {
    const e = g.entries.find((x) => x.id === r.id)!;
    return `${VERB[r.verdict]} “${g.kjv_form}” → “${e.update}”${r.applies_when ? `: ${r.applies_when}` : ""}`;
  }).join("; ");
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The verses a drift answer would change from how they read now, by the wording it gives them. */
function driftChanges(f: DriftGroup, answers: DriftAnswer[]): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const v of f.verses) {
    const a = answers.find((x) => x.verse_id === v.id), to = a?.wording ?? f.kjv_form;
    if (!a || same(to, v.parts[1])) continue;
    by.set(to, [...(by.get(to) ?? []), v.ref.replace(/^.* /, "")]);
  }
  return by;
}

function driftSummary(f: DriftGroup): string {
  const list = judgeDrift(f);
  if (!list) return "No complete answer";
  const by = driftChanges(f, list);
  if (!by.size) return "Leave every verse as it reads";
  return [...by].map(([to, refs]) => `“${to}” in ${refs.join(", ")}`).join("; ");
}

/** The judge's answer in a line: "Keep everywhere", or each distinct answer with where it applies. */
export function judgeSummary(c: Call): string {
  if (isProp(c)) return rulingSummary(c.g);
  if (isDrift(c)) return driftSummary(c.f);
  const list = judgeAnswers(c);
  if (!list) return "No complete answer";
  if (list.every((a) => a.wording === null)) return isWord(c) ? "Keep everywhere" : "Keep the KJV words";
  const by = new Map<string, string[]>();
  for (const a of list) by.set(said(a), [...(by.get(said(a)) ?? []), a.verse_id.split(".").slice(1).join(":")]);
  return [...by].map(([s, refs]) => (by.size > 1 || !isWord(c) ? `${s} (${refs.join(", ")})` : `${s} everywhere`)).join("; ");
}

export const sureness = (j: Judged<unknown>) => `${Math.round(j.confidence * 100)}% sure`;
