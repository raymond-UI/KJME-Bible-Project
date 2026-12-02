// The blind judge, run locally: headless `claude -p` with no tools, settings or session, so it sees only the prompt.
// Shared by scripts/blind-compare.ts (two runs) and scripts/judge-run.ts (one run against the KJV).
import { parseReply, type V } from "./compare.js";

export interface JudgeOpts { bin: string; model: string; effort: string; systemFile: string }

/** The judge's environment: bun loads harness/.env, and an API key there would bill the API, not the subscription. */
export function subscriptionEnv(from: Record<string, string | undefined> = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(from)) if (v !== undefined && k !== "ANTHROPIC_API_KEY") env[k] = v;
  return env;
}

/** One judge call; the reply text and what it cost. */
export async function askClaude(o: JudgeOpts, user: string): Promise<{ text: string; cost: number }> {
  const p = Bun.spawn([o.bin, "-p", "--model", o.model, "--effort", o.effort, "--system-prompt-file", o.systemFile, "--output-format", "json",
    "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"],
  { stdin: new Blob([user]), stdout: "pipe", stderr: "pipe", env: subscriptionEnv() });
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

// ---------- one run against the KJV ----------

const SEVERITIES = ["error", "concern", "suggestion"] as const;
export interface Finding { verse: string; kjv: string; text: string; severity: (typeof SEVERITIES)[number]; kind: string; why: string; fix: string | null }

/** The single-run judge's system prompt: the edition's goal, the update rules, what to report and the reply format. */
export const singleSystem = (rules: string) => `You are an expert judge of English Bible revision, with a working knowledge of Biblical Hebrew, New Testament Greek and Early Modern English.

You are checking a proposed update of a King James Version (1769) passage. The goal of the edition: the KJV with its English updated for modern readers, meaning unchanged. Keep the KJV's wording, word order and cadence wherever a modern reader understands it correctly; change only archaic forms, words no longer understood, and words whose meaning has shifted so that a modern reader would misread them. Never add interpretation. The rules the editors follow are below.

You are not told how the update was made. Judge only the text. Number marks on "you" are not shown; ignore pronoun number. Thou/thee/ye becoming "you" and -eth/-est endings becoming modern forms are expected.

<rules>
${rules}
</rules>

Look for, in this order:
- error: the update changes the meaning (sense, tense, mood, agency, connotation), resolves an ambiguity the KJV keeps, misreads the Hebrew or Greek, adds interpretation, or leaves a word a modern reader will misread.
- concern: a change that is defensible but doubtful, or an archaic word or construction left that most modern readers will not understand.
- suggestion: a change that was not needed, or a smaller or more natural wording that keeps the meaning and cadence.
Report nothing for verses that are fine. Do not report the expected pronoun and verb-ending updates.

Reply with JSON only, no prose before or after:
{"findings":[{"verse":"1:10","kjv":"the KJV words at issue","text":"the update's words at issue","severity":"error|concern|suggestion","kind":"meaning|missed|unneeded|wording|rule","why":"one or two sentences","fix":"the wording you would use, or null"}],
 "scores":{"fidelity":1-5,"clarity":1-5,"restraint":1-5},
 "summary":"two sentences at most"}

fidelity: the meaning of the KJV (and the original behind it) is kept exactly. clarity: a modern reader understands it correctly. restraint: nothing is changed that did not need changing, and the KJV's cadence survives.`;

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
