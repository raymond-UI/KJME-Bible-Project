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

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
/** Written by a model in a run (created_in is the decision id, "D-..."), not by a person in the seed, the pre-pass, a hand edit or a ruling. */
const modelMade = (e: GlossaryEntry) => !!e.created_in?.startsWith("D-") && !e.ratified_by;
const normSense = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

export class Glossary {
  version = 0;
  entries: GlossaryEntry[] = [];
  /**
   * autoRatify off (the shared glossary): uses are counted, but no entry is ratified without a human, and an entry
   * a model wrote stays `proposed` until one promotes it. Seed and pre-pass entries were written by a person, so
   * they still become `provisional` (checked by C6) on first use.
   */
  constructor(private path: string, private ratifyAfter: number, private autoRatify = true) {}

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

  /** Entries whose forms occur in the text (whole-token match). */
  relevant(texts: string[]): GlossaryEntry[] {
    const toks = texts.map((t) => tokenize(t).map((x) => x.norm));
    return this.entries.filter((e) => e.status !== "rejected" && this.formsOf(e).some((f) => {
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
   * A human's answers, entered as ratified rulings so the same question is not asked again. An entry with the
   * same form and rendering is ratified in place; otherwise a new entry pinned to the verse is added.
   */
  rule(answers: Ruling[], by: string, decisionId: string): string[] {
    const ids: string[] = [];
    for (const a of answers) {
      const update = a.wording ?? "KEEP";
      const e = this.entries.find((x) => x.status !== "rejected" && x.kjv_form.toLowerCase() === a.kjv.toLowerCase() && x.update.toLowerCase() === update.toLowerCase())
        ?? this.addRuling(a, update, decisionId);
      e.status = "ratified"; e.ratified_by = by; e.held = null;
      if (!(e.examples ?? []).includes(a.verse_id)) e.examples = [...(e.examples ?? []), a.verse_id];
      ids.push(e.id);
    }
    if (ids.length) { this.version++; this.save(); }
    return ids;
  }

  private addRuling(a: Ruling, update: string, decisionId: string): GlossaryEntry {
    const e: GlossaryEntry = {
      id: this.newId(a.kjv, update), kjv_form: a.kjv, sense: `as in ${a.verse_id}`, update, category: a.category ?? (update === "KEEP" ? "keep" : "archaic_word"),
      applies_when: `the sense ruled for ${a.verse_id}`, examples: [], status: "ratified", uses: 0, created_in: decisionId,
    };
    this.entries.push(e);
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
