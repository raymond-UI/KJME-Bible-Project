// Glossary store: seeded from data/glossary.seed.json, versioned, with provisional/ratified lifecycle.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { holdLock, readJson, writeJson, now } from "./util.js";
import { tokenize } from "./text.js";

export interface GlossaryEntry {
  id: string;
  kjv_form: string;
  forms?: string[];
  sense: string;
  update: string;
  category: string;
  /** When this form has more than one sense: the context this one applies in, and where it does not. */
  applies_when?: string;
  not_when?: string;
  examples?: string[];
  exceptions?: string[];
  status: "proposed" | "provisional" | "ratified" | "rejected";
  uses?: number;
  created_in?: string | null;
  ratified_by?: string | null;
  notes?: string;
  /** Applies only in these verses: a human's answer on one verse rules that verse, not the edition. No list means edition-wide. */
  verses?: string[];
  /** Paused by an open glossary_conflict: uses are counted, but the status does not move until a human resolves it. */
  held?: string | null;
}

export interface GlossaryProposal { kjv_form: string; sense: string; update: string; category: string; applies_when?: string; not_when?: string; example?: string; notes?: string }

/** A human's answer on an escalation, entered as a ratified ruling. */
export interface Ruling { verse_id: string; kjv: string; wording: string | null; category?: string }

export interface Conflict { kjv_form: string; sense: string; existing: string; proposed: string; existing_id: string; decision_id: string }

/** The glossary file a run uses: a shared one (config.glossary.path, relative to the harness) carries rulings from
 * one run to the next; without it each run keeps its own. A mock run always keeps its own, so scripted decisions
 * never count as uses of real entries. */
export function glossaryFile(shared: string | undefined, harness: string, perRun: string, mock = false): string {
  return shared && !mock ? resolve(harness, shared) : perRun;
}

/** The shared glossary a config names, for glossary-review; an error when it names none. */
export function sharedGlossary(config: { glossary?: { path?: string; seed?: string; ratify_after_uses?: number } }): { path: string; seed: string; ratifyAfter: number } {
  const g = config.glossary;
  if (!g?.path) throw new Error("glossary-review works on the shared glossary: give --config main.config.json");
  return { path: g.path, seed: g.seed ?? "data/glossary.seed.json", ratifyAfter: g.ratify_after_uses ?? 3 };
}

/** One line per reviewed entry: its rendering, status and, if it has one, its verse scope. */
export const reviewLine = (e: GlossaryEntry) => `${e.id}: ${e.kjv_form} -> ${e.update} ${e.status}${e.verses?.length ? ` (only ${e.verses.join(", ")})` : ""}`;

/** glossary-review's arguments: one verdict, the entry ids, and the person giving it. */
export function reviewArgs(opts: Record<string, string | boolean>): { verdict: "approve" | "reject"; ids: string[]; by: string } {
  const list = opts.approve ?? opts.reject;
  if (!list || (opts.approve && opts.reject) || list === true) throw new Error("give --approve <id,id> or --reject <id,id>, not both");
  if (!opts.by || opts.by === true) throw new Error("give --by <name>: only a person approves or rejects entries");
  return { verdict: opts.approve ? "approve" : "reject", ids: String(list).split(",").map((x) => x.trim()).filter(Boolean), by: String(opts.by) };
}

/** A person's ruling on one proposed entry: approve it, reject it, or approve it only where `applies_when` says. */
export interface GlossaryRuling { id: string; verdict: "approve" | "reject" | "narrow"; applies_when?: string }

const VERDICTS = ["approve", "reject", "narrow"];

/** One ruling, checked: an entry id, a known verdict, and for a narrowing the place it applies. */
function oneRuling(r: any): GlossaryRuling {
  if (typeof r?.id !== "string" || !r.id) throw new Error("each ruling needs an entry id");
  if (!VERDICTS.includes(r.verdict)) throw new Error(`entry ${r.id}: verdict must be approve, reject or narrow`);
  if (r.verdict !== "narrow") return { id: r.id, verdict: r.verdict };
  const when = String(r.applies_when ?? "").trim();
  if (!when) throw new Error(`entry ${r.id}: narrowing needs applies_when`);
  return { id: r.id, verdict: "narrow", applies_when: when };
}

/** glossary-rule's --rulings: each entry once, a known verdict, and a narrowing that says where it applies. */
export function rulingsArg(raw: unknown): GlossaryRuling[] {
  const list = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!Array.isArray(list) || !list.length) throw new Error("give --rulings '[{id, verdict: approve|reject|narrow, applies_when}]'");
  const out = list.map(oneRuling);
  const twice = out.find((r, i) => out.findIndex((x) => x.id === r.id) !== i);
  if (twice) throw new Error(`entry ${twice.id} is ruled twice`);
  return out;
}

/** Apply a person's rulings, all or none: every entry must still be an open proposal. */
export function applyRulings(g: Glossary, rulings: GlossaryRuling[], by: string): GlossaryEntry[] {
  const closed = rulings.filter((r) => g.get(r.id)?.status !== "proposed").map((r) => r.id);
  if (closed.length) throw new Error(`not open proposals: ${closed.join(", ")}`);
  return rulings.map((r) => g.review(r.id, r.verdict === "reject" ? "reject" : "approve", by, false, r.applies_when));
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
/** Written by a model in a run (created_in is the decision id, "D-..."), not by a person in the seed, the pre-pass, a hand edit or a ruling. */
const modelMade = (e: GlossaryEntry) => !!e.created_in?.startsWith("D-") && !e.ratified_by;
/** A model's entry no person has approved: kept for review, but shown to no agent, so it steers nothing (audit review point 1). */
const unapproved = (e: GlossaryEntry) => e.status === "proposed" && modelMade(e);
/** An entry scoped to verses applies only there; one with no list applies everywhere. */
export const appliesIn = (e: Pick<GlossaryEntry, "verses">, verseId: string) => !e.verses?.length || e.verses.includes(verseId);
/** Ratified by a person, not by use counts. */
const personRuled = (e: GlossaryEntry) => e.status === "ratified" && !!e.ratified_by && e.ratified_by !== "auto";
const sameRendering = (e: GlossaryEntry, kjv: string, update: string) => e.kjv_form.toLowerCase() === kjv.toLowerCase() && e.update.toLowerCase() === update.toLowerCase();
/** Add a verse to a ruling: to its scope if it has one (an edition-wide ruling stays so), and to its examples. */
function joinVerse(e: GlossaryEntry, verseId: string): void {
  if (e.verses?.length && !e.verses.includes(verseId)) e.verses = [...e.verses, verseId];
  if (!(e.examples ?? []).includes(verseId)) e.examples = [...(e.examples ?? []), verseId];
}
const normSense = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

export class Glossary {
  version = 0;
  entries: GlossaryEntry[] = [];
  /**
   * autoRatify off (the shared glossary): uses are counted, but no entry is ratified without a human, and an entry
   * a model wrote stays `proposed` until one promotes it. Seed and pre-pass entries were written by a person, so
   * they still become `provisional` (checked by C6) on first use.
   */
  constructor(readonly path: string, private ratifyAfter: number, private autoRatify = true) {}

  static open(path: string, seedPath: string, ratifyAfter: number, autoRatify = true): Glossary {
    const g = new Glossary(path, ratifyAfter, autoRatify);
    const seed: GlossaryEntry[] = readJson(seedPath).entries.map((e: GlossaryEntry) => ({ ...e, uses: 0 }));
    if (!existsSync(path)) { g.entries = seed; g.save(); return g; }
    const d = readJson(path);
    g.version = d.glossary_version;
    g.entries = d.entries;
    g.addSeeds(seed);
    return g;
  }

  /** Seed entries added since this glossary was made join it, so a shared glossary gets them too. Ids already here win. */
  addSeeds(seed: GlossaryEntry[]): string[] {
    const have = new Set(this.entries.map((e) => e.id));
    const fresh = seed.filter((e) => !have.has(e.id));
    if (!fresh.length) return [];
    this.entries.push(...fresh);
    this.version++;
    this.save();
    return fresh.map((e) => e.id);
  }

  save(): void {
    holdLock(this.path);
    writeJson(this.path, { glossary_version: this.version, saved_at: now(), entries: this.entries });
  }

  formsOf(e: GlossaryEntry): string[] {
    return [e.kjv_form, ...(e.forms ?? [])];
  }

  /** Entries in force for these verses whose forms occur in them (whole-token match). Unapproved model entries and entries scoped to other verses are left out. */
  relevant(verses: { id: string; text: string }[]): GlossaryEntry[] {
    const toks = verses.map((v) => tokenize(v.text).map((x) => x.norm));
    const inScope = (e: GlossaryEntry) => verses.some((v) => appliesIn(e, v.id));
    return this.entries.filter((e) => e.status !== "rejected" && !unapproved(e) && inScope(e) && this.formsOf(e).some((f) => {
      const p = tokenize(f).map((x) => x.norm);
      return toks.some((ts) => ts.some((_, i) => p.every((w, k) => ts[i + k] === w)));
    }));
  }

  get(id: string): GlossaryEntry | undefined {
    return this.entries.find((e) => e.id === id);
  }

  /** Record that an accepted decision applied these entries. Returns ids whose status changed. */
  recordUses(ids: string[]): string[] {
    const changed: string[] = [];
    for (const id of new Set(ids)) {
      const e = this.get(id);
      if (!e || e.status === "rejected") continue;
      e.uses = (e.uses ?? 0) + 1;
      if (this.advance(e)) changed.push(id);
    }
    if (ids.length) { this.version++; this.save(); }
    return changed;
  }

  /** Move a used entry along: proposed to provisional, and (per-run glossaries only) provisional to ratified. */
  private advance(e: GlossaryEntry): boolean {
    if (e.held) return false;
    const before = e.status;
    if (e.status === "proposed" && (this.autoRatify || !modelMade(e))) e.status = "provisional";
    if (this.autoRatify && e.status === "provisional" && (e.uses ?? 0) >= this.ratifyAfter) { e.status = "ratified"; e.ratified_by = "auto"; }
    return e.status !== before;
  }

  /**
   * Add coordinator proposals. Identical proposals merge; different updates for the same form+sense conflict and
   * hold the existing entry. A new entry needs `applies_when`, or it is refused: an entry with no sense condition
   * fires on every use of the word.
   */
  propose(proposals: GlossaryProposal[], decisionId: string): { added: string[]; conflicts: Conflict[]; refused: string[] } {
    const added: string[] = [], conflicts: Conflict[] = [], refused: string[] = [];
    for (const p of proposals) {
      if (!p?.kjv_form || !p?.update) continue;
      const sameForm = (e: GlossaryEntry) => e.kjv_form.toLowerCase() === p.kjv_form.toLowerCase();
      // Same form and same rendering is one decision, however the sense is worded: merge it.
      const dup = this.entries.find((e) => sameForm(e) && e.update.toLowerCase() === p.update.toLowerCase() && e.status !== "rejected");
      if (dup) {
        if (p.example && !(dup.examples ?? []).includes(p.example)) dup.examples = [...(dup.examples ?? []), p.example];
        if (normSense(dup.sense) !== normSense(p.sense) && !(dup.notes ?? "").includes(p.sense)) dup.notes = [dup.notes, `also: ${p.sense}`].filter(Boolean).join("; ");
        continue;
      }
      const same = this.entries.find((e) => sameForm(e) && normSense(e.sense) === normSense(p.sense));
      if (same) {
        if (same.update.toLowerCase() !== p.update.toLowerCase()) {
          conflicts.push({ kjv_form: p.kjv_form, sense: p.sense, existing: same.update, proposed: p.update, existing_id: same.id, decision_id: decisionId });
          same.held = decisionId;
        }
        else if (p.example && !(same.examples ?? []).includes(p.example)) same.examples = [...(same.examples ?? []), p.example];
        continue;
      }
      if (!p.applies_when?.trim() || /[()[\]]/.test(p.kjv_form)) { refused.push(`${p.kjv_form} -> ${p.update}`); continue; }
      const id = this.newId(p.kjv_form, p.update);
      this.entries.push({
        id, kjv_form: p.kjv_form, sense: p.sense, update: p.update, category: p.category,
        applies_when: p.applies_when, ...(p.not_when ? { not_when: p.not_when } : {}),
        examples: p.example ? [p.example] : [], status: this.autoRatify ? "provisional" : "proposed", uses: 0, created_in: decisionId, notes: p.notes,
      });
      added.push(id);
    }
    if (added.length || conflicts.length) { this.version++; this.save(); }
    return { added, conflicts, refused };
  }

  private newId(form: string, update: string): string {
    let id = `g-${slug(form)}-${slug(update === "KEEP" ? "keep" : update)}`;
    while (this.get(id)) id += "-x";
    return id;
  }

  /**
   * A human's answers, entered as ratified rulings so the same question is not asked again in that verse. A ruling
   * covers the verse it answered, not the edition: an answer on one verse must not open the word everywhere. It
   * joins a ruling already made for the same form and rendering; other entries are left as they are. `edition`
   * makes the ruling apply everywhere: a person's answer to a word's question, which lists every verse it is in.
   */
  rule(answers: Ruling[], by: string, decisionId: string, edition = false): string[] {
    const ids: string[] = [];
    for (const a of answers) {
      const update = a.wording ?? "KEEP";
      const e = this.entries.find((x) => personRuled(x) && sameRendering(x, a.kjv, update))
        ?? (edition ? this.adoptProposal(a.kjv, update, by) : undefined) ?? this.addRuling(a, update, decisionId, by);
      // An answer to a word's question rules the word everywhere, not one verse.
      if (edition) delete e.verses;
      else joinVerse(e, a.verse_id);
      ids.push(e.id);
    }
    if (ids.length) { this.version++; this.save(); }
    return ids;
  }

  /** A model's open entry with this rendering, ratified by the person who ruled the word edition-wide. */
  private adoptProposal(kjv: string, update: string, by: string): GlossaryEntry | undefined {
    const e = this.entries.find((x) => x.status !== "rejected" && x.status !== "ratified" && sameRendering(x, kjv, update));
    if (e) { e.status = "ratified"; e.ratified_by = by; e.held = null; }
    return e;
  }

  private addRuling(a: Ruling, update: string, decisionId: string, by: string): GlossaryEntry {
    const e: GlossaryEntry = {
      id: this.newId(a.kjv, update), kjv_form: a.kjv, sense: `as in ${a.verse_id}`, update, category: a.category ?? (update === "KEEP" ? "keep" : "archaic_word"),
      applies_when: `the sense ruled for ${a.verse_id}`, examples: [], status: "ratified", ratified_by: by, verses: [a.verse_id], uses: 0, created_in: decisionId,
    };
    this.entries.push(e);
    return e;
  }

  /**
   * A person's verdict on an entry: approve it (ratified) or reject it. `edition` drops a verse scope, so a ruling
   * made on one verse applies everywhere; only a person decides that.
   */
  review(id: string, verdict: "approve" | "reject", by: string, edition = false, when?: string): GlossaryEntry {
    const e = this.get(id);
    if (!e) throw new Error(`glossary entry ${id} not found`);
    if (verdict === "reject") { e.status = "rejected"; e.notes = [e.notes, `rejected by ${by}`].filter(Boolean).join("; "); }
    else {
      e.status = "ratified"; e.ratified_by = by; e.held = null; if (edition) delete e.verses;
      if (when) { e.applies_when = when; e.notes = [e.notes, `narrowed by ${by}`].filter(Boolean).join("; "); }
    }
    this.version++; this.save();
    return e;
  }

  /** Resolve a glossary_conflict: keep the existing entry, or replace it with the proposed rendering. Both are human rulings. */
  settle(c: { existing_id: string; proposed: string; decision_id: string }, pick: "existing" | "proposed", by: string): string {
    const e = this.get(c.existing_id);
    if (!e) throw new Error(`glossary entry ${c.existing_id} not found`);
    e.held = null;
    if (pick === "existing") { e.status = "ratified"; e.ratified_by = by; this.version++; this.save(); return e.id; }
    e.status = "rejected"; e.notes = [e.notes, `replaced by ${by}`].filter(Boolean).join("; ");
    const n: GlossaryEntry = { ...e, id: this.newId(e.kjv_form, c.proposed), update: c.proposed, status: "ratified", ratified_by: by, uses: 0, created_in: c.decision_id, notes: undefined };
    this.entries.push(n);
    this.version++; this.save();
    return n.id;
  }
}
