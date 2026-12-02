// The viewer data contract. Produced by harness/src/viewer.ts (buildViewerData); this app only renders it.

/** One piece of display text. `c` holds classes (it, chg, cat-*, mech, ins, del), `k` the change ids it covers, `m` a pronoun number marker. */
export interface Run { t: string; c?: string; k?: string; m?: "pl" | "sg" }

export interface Evidence { lookup_id: string; note?: string }

export interface Change {
  id: string; kjv: string; update: string; category: string; reason: string;
  glossary_id?: string; auto: boolean; uncertain: boolean; evidence: Evidence[];
}

export interface Verse {
  id: string; ref: string; ch: number; v: number; status: string; batch: string; decision: string;
  runs: { read: Run[]; kjv: Run[]; inline: Run[] };
  issues: string[];
  changes: Change[];
}

export interface Gates { G1?: string; G2?: string; [k: string]: string | undefined }

export interface ReviewOfCandidate {
  gates: Gates; scores: Record<string, number> | null; weighted: number | null; notes: string[]; comments: unknown[];
}

export interface BatchReview { reviewer: string; round: number; id: string; summary: string; candidates: Record<string, ReviewOfCandidate> }

export interface Candidate {
  id: string; author: string; eligible: boolean | null; passed_checks: boolean | null;
  verses: Record<string, { text: string; runs: Run[] }>;
}

export interface Decision {
  id: string; outcome: string; winner: string | null; winner_author: string | null; decided_by: string;
  confidence: number | null; rationale: string; debate: { ran?: boolean } | null; eligible: string[]; supersedes: string | null; at: string;
}

export interface Batch {
  id: string; verses: string[];
  decision: Decision | null;
  reviews: BatchReview[];
  candidates: Candidate[];
  escalation: { id: string; status: string; trigger: string; question: string; resolved_by: string | null; resolution: string | null } | null;
}

export interface ChangePair { from: string; to: string; verse: string }

/** One way to answer a disputed span. `wording` null keeps the KJV words. `parts` is the verse split around the span. */
export interface Choice {
  kjv: string; wording: string | null; category?: string; from: string[]; recommended: boolean;
  objections: { reviewer: string; note: string }[];
  parts: [string, string, string];
}

/** One disputed KJV span in one verse, and every distinct answer to it. `chosen` is the answer a decided passage took, or -1. */
export interface Question { verse: string; ref: string; kjv: string; choices: Choice[]; chosen: number }

/** Where the judge's answer puts an item: sure and agrees with the translators, sure and disagrees, or unsure. */
export type Pile = "confirm" | "look" | "review";
/** The blind judge's pre-answer for an open item. Shown and offered to the person, never saved by itself. */
export interface Judged<A> { answer: A; reason: string; rule: string | null; confidence: number; pile: Pile }
/** The judge's answer to one held question: a listed choice by position, or its own wording (`choice` null). */
export interface HeldPick { verse_id: string; kjv: string; choice: number | null; wording: string | null }

/** An escalated passage: the disputed words as questions, and the edits that stand whatever the answers. */
export interface PassageDecision {
  batch: string; status: string; resolved_by: string | null; resolution: string | null;
  passage: string; focus: string; verses: string[]; focus_verses: string[];
  question: string; context: string; why: string; rerun: string; technical: string; trigger: string;
  questions: Question[];
  settled: ChangePair[];
  judge?: Judged<HeldPick[]> | null;
}

/** One verse a doubted word is in: the accepted text split around the word, and what the translator asked. */
export interface WordVerse { verse: string; ref: string; batch: string; kjv: string; question: string; status: string; parts: [string, string, string] }

/** A doubted word, asked once for every verse it is in. `answer` is the person's, once resolved. */
export interface WordQuestion {
  id: string; key: string; status: string; forms: string[]; escalations: string[]; verses: WordVerse[];
  answer: { kjv: string; wording: string | null }[] | null;
  judge?: Judged<{ verse_id: string; kjv: string; wording: string | null }[]> | null;
}

/** A person's ruling on one proposed glossary entry; narrow approves it only where `applies_when` says. */
export interface GlossaryRuling { id: string; verdict: "approve" | "reject" | "narrow"; applies_when?: string }
/** The judge's ruling, which may also be "review": it would not rule either way. */
export interface JudgedRuling { id: string; verdict: GlossaryRuling["verdict"] | "review"; applies_when?: string }

/** Proposed glossary entries for one KJV form that no person has ruled on, with the form's other entries beside them. */
export interface GlossaryProposal {
  id: string; kjv_form: string;
  entries: { id: string; sense: string; update: string; applies_when?: string; not_when?: string; examples: { id: string; ref: string; kjv: string | null }[] }[];
  existing: { id: string; sense: string; update: string; status: string }[];
  judge?: Judged<JudgedRuling[]> | null;
}

/** How a drift group's form should read in one verse: `wording` null keeps the KJV word. */
export interface DriftAnswer { verse_id: string; wording: string | null }

/** A KJV form rendered more than one way in the book: a sample of its verses, each as it reads now. */
export interface DriftGroup {
  id: string; kjv_form: string; total: number; status: string;
  /** The verses the consistency pass would patch, and what to. */
  patched: Record<string, string | null>;
  ruling: DriftAnswer[] | null;
  verses: { id: string; ref: string; kjv: string; parts: [string, string, string] }[];
  judge?: Judged<{ verdict: string; verses: DriftAnswer[]; changes: string[] }> | null;
}

export interface GlossaryEntry {
  id: string; kjv_form: string; forms: string[]; sense: string; update: string; category: string;
  status: string; uses: number; examples: string[]; notes: string; seed: boolean;
}

export interface RunSummary {
  id: string; generated: string; spend_usd: number;
  verses: number; accepted: number; pending: number; batches: number; debated: number;
  open_escalations: number; glossary_conflicts: number; changes: number; mechanical: number;
  wins: Record<string, number>;
  verification: { checked: number; issues: { verse: string; issue: string }[] };
}

export interface ViewerData {
  decisions: PassageDecision[];
  /** Doubted words, one card each. Older exports have none. */
  words?: WordQuestion[];
  /** Proposed glossary entries awaiting a ruling. Older exports have none. */
  proposals?: GlossaryProposal[];
  /** Consistency drift groups. Older exports have none. */
  drifts?: DriftGroup[];
  run: RunSummary;
  book: string;
  chapters: number[];
  verses: Verse[];
  batches: Record<string, Batch>;
  glossary: GlossaryEntry[];
  lookups: Record<string, { agent: string; query: unknown; summary: string }>;
  /** Rule codes (R4, P1, G1, S2) with a short definition, from the rule documents. Older exports have none. */
  rules?: Record<string, Rule>;
}
export interface Rule { title: string; text: string }

/** data/index.json: every book exported into the app. Written by `bun src/cli.ts export-viewer`. */
export interface ManifestBook { code: string; book: string; run: string; file: string; verses: number; edits: number; /** Cards still to answer (older exports lack it). */ open?: number; generated: string }
export interface Manifest { books: ManifestBook[] }
