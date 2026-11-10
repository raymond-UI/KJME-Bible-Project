// The blind judge, run locally: headless `claude -p` with no tools, settings or session, so it sees only the prompt.
// Shared by scripts/blind-compare.ts (two runs) and scripts/judge-run.ts (one run against the KJV).
import { parseReply, type V } from "./compare.js";

export interface JudgeOpts { bin: string; model: string; effort: string; systemFile: string }

/** One judge call; the reply text and what it cost. */
export async function askClaude(o: JudgeOpts, user: string): Promise<{ text: string; cost: number }> {
  const p = Bun.spawn([o.bin, "-p", "--model", o.model, "--effort", o.effort, "--system-prompt-file", o.systemFile, "--output-format", "json",
    "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"],
  { stdin: new Blob([user]), stdout: "pipe", stderr: "pipe" });
  const out = await new Response(p.stdout).text();
  await p.exited;
  try { const env = JSON.parse(out); return { text: String(env.result ?? ""), cost: env.total_cost_usd ?? 0 }; } catch { return { text: out, cost: 0 }; }
}

/** Ask until the reply parses as JSON, three tries. */
export async function judgeJson(ask: (user: string) => Promise<{ text: string; cost: number }>, user: string): Promise<{ json: any; cost: number }> {
  for (let attempt = 1; ; attempt++) {
    const r = await ask(user);
    try { return { json: parseReply(r.text), cost: r.cost }; } catch { if (attempt === 3) throw new Error(`judge failed: ${r.text.slice(0, 400)}`); }
  }
}

/** Run fn over every item, `par` at a time. */
export async function pool<T>(items: T[], par: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: par }, async () => { for (let it = items[next++]; it !== undefined; it = items[next++]) await fn(it); }));
}

// ---------- one run against the KJV ----------

const SEVERITIES = ["error", "concern", "suggestion"] as const;
export interface Finding { verse: string; kjv: string; text: string; severity: (typeof SEVERITIES)[number]; kind: string; why: string; fix: string | null }

/** The single-run judge's user message: the KJV and the updated passage, by verse reference. */
export function singlePrompt(vs: V[], text: (v: V) => string): string {
  const lines = (f: (v: V) => string) => vs.map((v) => `${v.ref.replace(/^\S+ /, "")} ${f(v)}`).join("\n");
  return `<kjv>\n${lines((v) => v.kjv)}\n</kjv>\n\n<update>\n${lines(text)}\n</update>`;
}

/** A reply's findings, kept only when well formed; unknown severities count as concerns. */
export function findingsOf(json: any): Finding[] {
  const list: any[] = Array.isArray(json?.findings) ? json.findings : [];
  return list.filter((f) => f && f.verse && f.why).map((f) => ({
    verse: String(f.verse), kjv: String(f.kjv ?? ""), text: String(f.text ?? ""),
    severity: SEVERITIES.includes(f.severity) ? f.severity : "concern", kind: String(f.kind ?? "other"), why: String(f.why), fix: f.fix ? String(f.fix) : null,
  }));
}

/** Findings by severity and mean scores across passages. */
export function judgeTally(passages: { batch: string; scores?: Record<string, number>; findings: Finding[] }[]) {
  const count = Object.fromEntries(SEVERITIES.map((s) => [s, passages.reduce((n, p) => n + p.findings.filter((f) => f.severity === s).length, 0)]));
  const mean = (k: string) => {
    const s = passages.map((p) => p.scores?.[k]).filter((n): n is number => typeof n === "number");
    return s.length ? +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(2) : null;
  };
  return { count, scores: { fidelity: mean("fidelity"), clarity: mean("clarity"), restraint: mean("restraint") } };
}
