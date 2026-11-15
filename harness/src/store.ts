// Run directory: one folder per run, JSONL per record type, plus state.json for resume.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { appendJsonl, readJson, readJsonl, writeJson, now } from "./util.js";

export type BatchState = "queued" | "translating" | "checking" | "reviewing" | "debating" | "coordinating" | "accepted" | "escalated" | "failed";

export class Store {
  state: { run_id: string; created_at: string; batches: Record<string, { state: BatchState; updated_at: string; error?: string }>; spend_usd: number; sub_usd?: number;
    /** The config the run was made with (relative to the harness) and its glossary file (relative to the run). */
    config?: string; glossary?: string;
    /** The one book this run covers, and whether it ran on the mock model (runscope.ts). */
    book?: string; mock?: boolean };
  constructor(public dir: string, runId: string) {
    mkdirSync(dir, { recursive: true });
    const p = join(dir, "state.json");
    this.state = existsSync(p) ? readJson(p) : { run_id: runId, created_at: now(), batches: {}, spend_usd: 0 };
    this.save();
  }
  path(name: string): string { return join(this.dir, name); }
  save(): void { writeJson(this.path("state.json"), this.state); }
  setBatch(id: string, state: BatchState, error?: string): void {
    this.state.batches[id] = { state, updated_at: now(), ...(error ? { error } : {}) };
    this.save();
  }
  batchState(id: string): BatchState | undefined { return this.state.batches[id]?.state; }
  add(kind: string, record: unknown): void { appendJsonl(this.path(`record/${kind}.jsonl`), record); }
  all<T = any>(kind: string): T[] { return readJsonl<T>(this.path(`record/${kind}.jsonl`)); }
  /** API spend counts toward the budget; subscription usage is tallied apart (`sub_usd`). */
  addSpend(usd: number, subscription = false): void {
    if (subscription) this.state.sub_usd = (this.state.sub_usd ?? 0) + usd;
    else this.state.spend_usd += usd;
    this.save();
  }
}
