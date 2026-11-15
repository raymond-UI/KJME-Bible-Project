// Model gateways: OpenRouter (OpenAI-compatible), Anthropic (Messages API), Claude Code (headless CLI), plus a mock for dry runs.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Each call runs a tool loop for the `lookup` tool and returns the final text, usage and cost.

export interface ToolDef { name: string; description: string; parameters: Record<string, unknown> }
export type ToolHandler = (name: string, args: any) => Promise<unknown>;
export interface CallRequest {
  agent: string; model: string; system: string; user: string; temperature?: number | null;
  maxTokens: number; tools?: ToolDef[]; onTool?: ToolHandler; maxToolCalls?: number;
  /** Reasoning control, e.g. {effort: "low"}: OpenRouter `reasoning`, Anthropic `output_config.effort`, `claude -p --effort`. */
  reasoning?: unknown;
  /** OpenRouter only: request JSON output (response_format json_object) on turns without tools. */
  jsonMode?: boolean;
  /** Stable per-conversation id, sent where a gateway asks for one (OpenCode Go). */
  session?: string;
}

export class TruncatedError extends Error {}
export interface CallResult {
  text: string; model: string; provider: string;
  usage: { input: number; output: number; cache_read: number; cache_write: number };
  cost_usd: number; tool_calls: number; turns: number;
}
/** `subscription`: the reported cost is an estimate on a flat plan, kept apart from the API budget. */
export interface Gateway { name: string; subscription?: boolean; call(req: CallRequest): Promise<CallResult> }

// USD per million tokens (Anthropic pricing page, checked 2026-11-08). Keep in sync with tools/preflight.py.
const ANTHROPIC_PRICES: Record<string, { in: number; cw: number; cr: number; out: number }> = {
  "claude-fable-5-1": { in: 10, cw: 12.5, cr: 0.25, out: 50 },
  "claude-opus-5-5": { in: 4, cw: 5, cr: 0.2, out: 20 },
  "claude-sonnet-5-5": { in: 2, cw: 2.5, cr: 0.1, out: 10 },
  "claude-haiku-5-5": { in: 0.1, cw: 0.125, cr: 0.01, out: 0.5 },
};

/** Ends a run cleanly: the batch in progress is left for the next run, which resumes where this one stopped. */
export class StopRun extends Error {}
/** A `claude -p` error reply that means the subscription's usage limit, not a fault in this call. */
export function isUsageLimit(r: { api_error_status?: number | null; result?: unknown }): boolean {
  return r.api_error_status === 429 || /usage limit|limit reached|hit your limit|rate.limit/i.test(String(r.result ?? ""));
}
/** A provider will not serve more calls for now: a subscription usage limit, a rate limit that outlasted the retries, or no credit. */
export class UsageLimit extends StopRun {}
/** A model with no price would count as $0 and the budget cap could never trip (A1-12): stop before the call. */
export class Unpriced extends StopRun {}

/** At the lookup limit the tools stay defined (earlier turns hold tool blocks the API checks against them), calls are
 * switched off, and any call the model still makes gets this answer instead of a lookup. */
const LIMIT_REACHED = { error: "lookup limit reached for this batch; answer from what you have" };
const atLimit = (req: CallRequest, used: number) => used >= (req.maxToolCalls ?? 8);

const NO_CREDIT = /credit balance|billing|quota|insufficient[_ ]funds/i;
/** Seconds to wait before retrying, from a retry-after header, capped so one call cannot stall a run for long. */
const retryAfter = (h: string | null) => Math.min(Number(h) || 0, 120);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Attempt = { ok: true; json: any } | { ok: false; err: any; retryAfterMs: number };

/**
 * How long one call may take before it is given up and retried (A1-S3). A hung connection would otherwise stall the
 * run for good. Ten minutes covers the longest auditor calls on record with room to spare.
 */
const CALL_TIMEOUT_MS = 10 * 60_000;

/** The POST and its body text, or the network error (a timeout named as one). */
async function send(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<{ res: Response; text: string } | { err: any }> {
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
    return { res, text: await res.text() };
  } catch (err: any) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    return { err: timedOut ? new Error(`no reply within ${Math.round(timeoutMs / 1000)}s from ${url}`) : err };
  }
}

/** One POST. Throws what must not be retried; returns a retryable failure (rate limit, server or network error, timeout). */
async function attemptPost(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<Attempt> {
  const sent = await send(url, headers, body, timeoutMs);
  if ("err" in sent) return { ok: false, err: sent.err, retryAfterMs: 0 };
  const { res, text } = sent;
  if (res.ok) return { ok: true, json: JSON.parse(text) };
  return httpFailure(res, text);
}

/** A non-OK reply: thrown when retrying cannot help, else a retryable failure. */
function httpFailure(res: Response, text: string): Attempt {
  const err: any = Object.assign(new Error(`HTTP ${res.status}: ${text.slice(0, 500)}`), { status: res.status });
  if (NO_CREDIT.test(text) && [400, 402, 403, 429].includes(res.status)) throw new UsageLimit(err.message);
  // A rejected key fails every call the same way: stop the run at once rather than failing batch after batch.
  if (res.status === 401) throw new StopRun(`${err.message}. Check the API key in harness/.env`);
  if (res.status !== 429 && res.status < 500) throw err;
  return { ok: false, err, retryAfterMs: retryAfter(res.headers.get("retry-after")) * 1000 };
}

/** POST JSON, retrying rate limits and server errors. Throws UsageLimit when the provider stops serving calls. */
export async function postJson(url: string, headers: Record<string, string>, body: unknown, tries = 6, wait = sleep, timeoutMs = CALL_TIMEOUT_MS): Promise<any> {
  let last: any;
  for (let attempt = 0; attempt < tries; attempt++) {
    const r = await attemptPost(url, headers, body, timeoutMs);
    if (r.ok) return r.json;
    last = r.err;
    await wait(Math.max(2000 * 2 ** Math.min(attempt, 4) + Math.random() * 1000, r.retryAfterMs));
  }
  // Still rate limited after every retry: stop the run rather than fail batch after batch.
  if (last?.status === 429) throw new UsageLimit(`rate limited after ${tries} tries: ${last.message}`);
  throw last;
}

export class OpenRouterGateway implements Gateway {
  name = "openrouter";
  constructor(private cfg: any, name?: string) { if (name) this.name = name; }
  async call(req: CallRequest): Promise<CallResult> {
    const keyEnv = this.cfg.api_key_env ?? "OPENROUTER_API_KEY";
    const key = process.env[keyEnv];
    if (!key) throw new Error(`${keyEnv} is not set`);
    const orExtras = this.cfg.openrouter_extras !== false;
    // OpenRouter reports each call's cost; other OpenAI-style endpoints need a configured price or `subscription`.
    if (!orExtras && !this.cfg.prices?.[req.model] && !this.cfg.subscription) throw new Unpriced(`no price for ${req.model} on ${this.name}: add inference prices for it, or mark the gateway subscription`);
    const messages: any[] = [{ role: "system", content: req.system }, { role: "user", content: req.user }];
    const tools = req.tools?.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
    const out: CallResult = { text: "", model: req.model, provider: "", usage: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, cost_usd: 0, tool_calls: 0, turns: 0 };
    for (let turn = 0; turn < 12; turn++) {
      const body: any = { model: req.model, messages, max_tokens: req.maxTokens };
      if (orExtras) { body.usage = { include: true }; body.provider = this.cfg.routing ?? { allow_fallbacks: false, data_collection: "deny", require_parameters: true }; }
      if (req.temperature != null) body.temperature = req.temperature;
      if (req.reasoning && orExtras) body.reasoning = req.reasoning;
      if (tools?.length) { body.tools = tools; if (atLimit(req, out.tool_calls)) body.tool_choice = "none"; }
      else if (req.jsonMode) body.response_format = { type: "json_object" };
      const r = await postJson(`${this.cfg.base_url ?? "https://openrouter.ai/api/v1"}/chat/completions`,
        { authorization: `Bearer ${key}`, ...(orExtras ? { "x-title": "KJME pilot" } : {}), ...(this.cfg.headers ?? {}), ...(req.session && this.cfg.session_header ? { [this.cfg.session_header]: req.session } : {}) }, body);
      out.turns++;
      out.model = r.model ?? out.model;
      out.provider = r.provider ?? out.provider;
      out.usage.input += r.usage?.prompt_tokens ?? 0;
      out.usage.output += r.usage?.completion_tokens ?? 0;
      out.usage.cache_read += r.usage?.prompt_tokens_details?.cached_tokens ?? 0;
      const lp = this.cfg.prices?.[req.model];
      out.cost_usd += r.usage?.cost ?? (lp ? ((r.usage?.prompt_tokens ?? 0) * lp.in + (r.usage?.completion_tokens ?? 0) * lp.out) / 1e6 : 0);
      const msg = r.choices?.[0]?.message;
      if (!msg) throw new Error(`OpenRouter: empty response ${JSON.stringify(r).slice(0, 300)}`);
      const calls = msg.tool_calls ?? [];
      if (calls.length && req.onTool) {
        messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: calls });
        for (const c of calls) {
          let args: any = {};
          try { args = JSON.parse(c.function?.arguments || "{}"); } catch { /* keep empty */ }
          const result = atLimit(req, out.tool_calls) ? LIMIT_REACHED : await req.onTool(c.function?.name, args);
          out.tool_calls++;
          messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result) });
        }
        continue;
      }
      out.text = typeof msg.content === "string" ? msg.content : (msg.content ?? []).map((p: any) => p.text ?? "").join("");
      if (r.choices?.[0]?.finish_reason === "length") {
        const e = new TruncatedError(`output truncated at max_tokens=${req.maxTokens} (reasoning may have used the allowance)`);
        (e as any).result = out;
        throw e;
      }
      return out;
    }
    throw new Error("OpenRouter: tool loop exceeded 12 turns");
  }
}

/** The optional field a 400 refuses, when this request sent it. */
function refusedField(e: any, body: any): "temperature" | "output_config" | null {
  if (e?.status !== 400) return null;
  const m = String(e.message);
  if (/temperature/i.test(m) && "temperature" in body) return "temperature";
  return /effort|output_config/i.test(m) && "output_config" in body ? "output_config" : null;
}

export class AnthropicGateway implements Gateway {
  name = "anthropic";
  /** Optional fields each model has refused in this run (A1-5): one model's refusal does not silence another's settings. */
  private dropped = new Map<string, Set<string>>();
  constructor(private cfg: any, name?: string, private warn: (m: string) => void = (m) => console.warn(m)) { if (name) this.name = name; }
  /** Optional request fields, less any the API has refused for this model in this run. */
  private extras(req: CallRequest): Record<string, unknown> {
    const effort = (req.reasoning as any)?.effort, gone = this.dropped.get(req.model);
    return {
      ...(req.temperature != null && !gone?.has("temperature") ? { temperature: req.temperature } : {}),
      ...(effort && !gone?.has("output_config") ? { output_config: { effort: String(effort) } } : {}),
    };
  }
  /** On a 400 naming an optional field this request sent, stop sending it for this model, and say so once. True when
   * the call should be retried without it. Judged by the request: parallel calls all send the field before the first
   * refusal lands. */
  private refused(e: any, body: any): boolean {
    const field = refusedField(e, body);
    if (!field) return false;
    const gone = this.dropped.get(body.model) ?? new Set<string>();
    if (!gone.has(field)) this.warn(`${body.model} refused ${field}; its configured value has no effect in this run. Remove it from the config.`);
    this.dropped.set(body.model, gone.add(field));
    return true;
  }
  async call(req: CallRequest): Promise<CallResult> {
    const keyEnv = this.cfg.api_key_env ?? "ANTHROPIC_API_KEY";
    const key = process.env[keyEnv];
    if (!key) throw new Error(`${keyEnv} is not set`);
    const caching = this.cfg.prompt_caching?.enabled !== false;
    const system = [{ type: "text", text: req.system, ...(caching ? { cache_control: { type: "ephemeral" } } : {}) }];
    const tools = req.tools?.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
    // The user message is resent on every tool turn; a second breakpoint caches it with the system prompt (A2-W9).
    const messages: any[] = [{ role: "user", content: caching ? [{ type: "text", text: req.user, cache_control: { type: "ephemeral" } }] : req.user }];
    const out: CallResult = { text: "", model: req.model, provider: this.name, usage: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, cost_usd: 0, tool_calls: 0, turns: 0 };
    const price = this.cfg.prices?.[req.model] ?? ANTHROPIC_PRICES[req.model];
    if (!price && !this.cfg.subscription) throw new Unpriced(`no price for ${req.model} on ${this.name}: add it to the price table or the gateway's prices, or mark the gateway subscription`);
    for (let turn = 0; turn < 12; turn++) {
      const body: any = { model: req.model, max_tokens: req.maxTokens, system, messages, ...this.extras(req) };
      if (tools?.length) { body.tools = tools; if (atLimit(req, out.tool_calls)) body.tool_choice = { type: "none" }; }
      let r: any;
      try {
        r = await postJson(`${this.cfg.base_url ?? "https://api.anthropic.com/v1"}/messages`,
          { "x-api-key": key, "anthropic-version": "2023-06-01", ...(this.cfg.bearer ? { authorization: `Bearer ${key}` } : {}), ...(this.cfg.headers ?? {}), ...(req.session && this.cfg.session_header ? { [this.cfg.session_header]: req.session } : {}) }, body);
      } catch (e: any) {
        if (this.refused(e, body)) { turn--; continue; }
        throw e;
      }
      out.turns++;
      out.model = r.model ?? out.model;
      const u = r.usage ?? {};
      out.usage.input += u.input_tokens ?? 0;
      out.usage.output += u.output_tokens ?? 0;
      out.usage.cache_read += u.cache_read_input_tokens ?? 0;
      out.usage.cache_write += u.cache_creation_input_tokens ?? 0;
      if (price) out.cost_usd += ((u.input_tokens ?? 0) * price.in + (u.output_tokens ?? 0) * price.out +
        (u.cache_read_input_tokens ?? 0) * price.cr + (u.cache_creation_input_tokens ?? 0) * price.cw) / 1e6;
      const content: any[] = r.content ?? [];
      const uses = content.filter((b) => b.type === "tool_use");
      if (r.stop_reason === "tool_use" && uses.length && req.onTool) {
        messages.push({ role: "assistant", content });
        const results = [];
        for (const b of uses) {
          const result = atLimit(req, out.tool_calls) ? LIMIT_REACHED : await req.onTool(b.name, b.input ?? {});
          out.tool_calls++;
          results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(result) });
        }
        messages.push({ role: "user", content: results });
        continue;
      }
      out.text = content.filter((b) => b.type === "text").map((b) => b.text).join("");
      if (r.stop_reason === "max_tokens") {
        const e = new TruncatedError(`output truncated at max_tokens=${req.maxTokens}`);
        (e as any).result = out;
        throw e;
      }
      return out;
    }
    throw new Error("Anthropic: tool loop exceeded 12 turns");
  }
}

/** Mock gateway: answers from a function, for dry runs without keys. */
export class MockGateway implements Gateway {
  name = "mock";
  constructor(private respond: (req: CallRequest) => string) {}
  async call(req: CallRequest): Promise<CallResult> {
    const text = this.respond(req);
    const input = Math.round((req.system.length + req.user.length) / 4), output = Math.round(text.length / 4);
    return { text, model: req.model, provider: "mock", usage: { input, output, cache_read: 0, cache_write: 0 }, cost_usd: 0, tool_calls: 0, turns: 1 };
  }
}

/**
 * Claude Code gateway: each call pipes the prompt into a headless `claude -p` session on the local login.
 * Claude Code's own system prompt, tools, settings, memory and MCP servers are all switched off; the agent
 * sees only the harness system prompt, the input, and the `lookup` tool (through claude-code-tools.ts).
 * Temperature cannot be set this way. max_tokens is passed as CLAUDE_CODE_MAX_OUTPUT_TOKENS.
 * Cost is Claude Code's reported list-price estimate.
 */
export class ClaudeCodeGateway implements Gateway {
  name = "claude-code";
  // fallow-ignore-next-line unused-class-member
  subscription = true;
  private bridge: { url: string; handlers: Map<string, { onTool: ToolHandler; left: number; used: number }> } | null = null;
  private workdir: string | null = null;
  constructor(private cfg: any) {}

  private ensureBridge() {
    if (this.bridge) return this.bridge;
    const handlers = new Map<string, { onTool: ToolHandler; left: number; used: number }>();
    const server = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      async fetch(req) {
        const h = handlers.get(req.headers.get("x-kjme-token") ?? "");
        if (!h) return new Response("unknown call", { status: 403 });
        const { name, args } = await req.json() as { name: string; args: any };
        if (h.left <= 0) return Response.json({ error: "Lookup limit for this batch reached. Answer with what you have." });
        h.left--; h.used++;
        return Response.json(await h.onTool(name, args));
      },
    });
    server.unref();
    this.bridge = { url: `http://127.0.0.1:${server.port}/tool`, handlers };
    return this.bridge;
  }

  /** An empty directory to run in, so no project CLAUDE.md or memory is picked up. */
  private cwd(): string {
    if (!this.workdir) this.workdir = mkdtempSync(join(tmpdir(), "kjme-cc-"));
    return this.workdir;
  }

  async call(req: CallRequest): Promise<CallResult> {
    const bin = this.cfg.bin ?? process.env.CLAUDE_BIN ?? "claude";
    const dir = this.cwd();
    const token = crypto.randomUUID();
    const sysFile = join(dir, `${token}.system.md`);
    writeFileSync(sysFile, req.system);
    const args = ["-p", "--model", req.model, "--system-prompt-file", sysFile, "--output-format", "json",
      "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"];
    const effort = (req.reasoning as any)?.effort;
    if (effort) args.push("--effort", String(effort));
    let handler: { onTool: ToolHandler; left: number; used: number } | undefined;
    if (req.tools?.length && req.onTool) {
      const b = this.ensureBridge();
      handler = { onTool: req.onTool, left: req.maxToolCalls ?? 8, used: 0 };
      b.handlers.set(token, handler);
      const t = req.tools[0];
      const mcp = { mcpServers: { kjme: { type: "stdio", command: process.execPath, args: [join(import.meta.dir, "claude-code-tools.ts")],
        env: { KJME_TOOL_URL: b.url, KJME_TOOL_TOKEN: token, KJME_TOOL_DEF: JSON.stringify(t) } } } };
      args.push("--mcp-config", JSON.stringify(mcp), "--allowedTools", `mcp__kjme__${t.name}`);
    }
    // A clean environment: no parent Claude Code session, and no API key, so the call uses the local login.
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID|CLAUDE_AGENT_SDK|CLAUDE_EFFORT)/.test(k)) env[k] = v;
    if (!this.cfg.use_api_key) delete env.ANTHROPIC_API_KEY;
    env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(req.maxTokens);
    try {
      const proc = Bun.spawn([bin, ...args], { cwd: dir, env, stdin: new Blob([req.user]), stdout: "pipe", stderr: "pipe" });
      const timer = setTimeout(() => proc.kill(), (this.cfg.timeout_s ?? 900) * 1000);
      const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      clearTimeout(timer);
      let r: any;
      try { r = JSON.parse(stdout); } catch { throw new Error(`claude exited ${code}: ${(stderr || stdout).slice(0, 500)}`); }
      const usage = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
      for (const m of Object.values<any>(r.modelUsage ?? {})) {
        usage.input += m.inputTokens ?? 0; usage.output += m.outputTokens ?? 0;
        usage.cache_read += m.cacheReadInputTokens ?? 0; usage.cache_write += m.cacheCreationInputTokens ?? 0;
      }
      const out: CallResult = {
        text: String(r.result ?? ""), model: Object.keys(r.modelUsage ?? {})[0] ?? req.model, provider: "claude-code",
        usage, cost_usd: Number(r.total_cost_usd ?? 0), tool_calls: handler?.used ?? 0, turns: Number(r.num_turns ?? 1),
      };
      if (r.is_error && isUsageLimit(r)) throw new UsageLimit(`claude: usage limit reached. ${String(r.result ?? "").slice(0, 200)}`);
      if (r.is_error) {
        const e: any = new Error(`claude: ${r.subtype ?? "error"} ${r.api_error_status ?? ""} ${String(r.result ?? "").slice(0, 400)}`);
        if (r.api_error_status) e.message = `HTTP ${r.api_error_status}: ${e.message}`;
        e.result = out;
        throw e;
      }
      if (r.stop_reason === "max_tokens") {
        const e = new TruncatedError(`output truncated at max_tokens=${req.maxTokens}`);
        (e as any).result = out;
        throw e;
      }
      return out;
    } finally {
      if (handler) this.bridge?.handlers.delete(token);
      rmSync(sysFile, { force: true });
    }
  }
}
