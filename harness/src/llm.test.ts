import { afterEach, describe, expect, test } from "bun:test";
import { isUsageLimit, postJson, StopRun, UsageLimit } from "./llm.js";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
function serve(...replies: [number, string, Record<string, string>?][]) {
  const seen: number[] = [];
  globalThis.fetch = (async () => {
    const [status, body, headers] = replies[Math.min(seen.length, replies.length - 1)]!;
    seen.push(status);
    return new Response(body, { status, headers });
  }) as unknown as typeof fetch;
  return seen;
}
const waits: number[] = [];
const noWait = async (ms: number) => { waits.push(ms); };

describe("postJson", () => {
  test("retries a rate limit and a server error, then returns", async () => {
    const seen = serve([429, "slow down"], [503, "busy"], [200, '{"ok":1}']);
    expect(await postJson("u", {}, {}, 6, noWait)).toEqual({ ok: 1 });
    expect(seen).toEqual([429, 503, 200]);
  });
  test("waits as long as retry-after asks, up to two minutes", async () => {
    waits.length = 0;
    serve([429, "x", { "retry-after": "90" }], [429, "x", { "retry-after": "9999" }], [200, "{}"]);
    await postJson("u", {}, {}, 6, noWait);
    expect(waits[0]).toBe(90_000);
    expect(waits[1]).toBe(120_000);
  });
  test("a call with no reply times out and is retried (A1-S3)", async () => {
    let n = 0;
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      if (n++ === 0) return new Promise((_, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason)));
      return new Response('{"ok":2}', { status: 200 });
    }) as unknown as typeof fetch;
    expect(await postJson("u", {}, {}, 3, noWait, 20)).toEqual({ ok: 2 });
    expect(n).toBe(2);
    globalThis.fetch = (async (_u: string, init: RequestInit) => new Promise((_, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason)))) as unknown as typeof fetch;
    const e = await postJson("u", {}, {}, 2, noWait, 10).catch((x) => x);
    expect(String(e.message)).toContain("no reply within");
  });
  test("stops the run when rate limits outlast the retries", async () => {
    serve([429, "rate_limit_error"]);
    const e = await postJson("u", {}, {}, 3, noWait).catch((x) => x);
    expect(e).toBeInstanceOf(UsageLimit);
    expect(e).toBeInstanceOf(StopRun);
  });
  test("stops the run at once when credit runs out", async () => {
    const seen = serve([400, '{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}']);
    expect(await postJson("u", {}, {}, 6, noWait).catch((x) => x)).toBeInstanceOf(UsageLimit);
    expect(seen.length).toBe(1);
  });
  test("stops the run at once when the key is rejected", async () => {
    const seen = serve([401, '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}']);
    const e = await postJson("u", {}, {}, 6, noWait).catch((x) => x);
    expect(e).toBeInstanceOf(StopRun);
    expect(e.message).toContain("Check the API key");
    expect(seen.length).toBe(1);
  });
  test("other client errors fail the call, not the run", async () => {
    serve([400, "bad request"]);
    const e = await postJson("u", {}, {}, 6, noWait).catch((x) => x);
    expect(e).not.toBeInstanceOf(StopRun);
    expect(e.status).toBe(400);
  });
});

test("isUsageLimit reads claude -p error replies", () => {
  expect(isUsageLimit({ api_error_status: 429 })).toBe(true);
  expect(isUsageLimit({ result: "Claude AI usage limit reached|1762790400" })).toBe(true);
  expect(isUsageLimit({ result: "You've hit your limit · resets 3pm" })).toBe(true);
  expect(isUsageLimit({ api_error_status: 500, result: "Overloaded" })).toBe(false);
});

describe("AnthropicGateway", () => {
  test("sends effort, and drops it for the run if the API refuses it", async () => {
    const { AnthropicGateway } = await import("./llm.js");
    process.env.TEST_ANTHROPIC_KEY = "k";
    const bodies: any[] = [];
    globalThis.fetch = (async (_u: string, init: any) => {
      const b = JSON.parse(init.body); bodies.push(b);
      if (b.output_config) return new Response('{"error":{"message":"output_config.effort: not supported"}}', { status: 400 });
      return new Response(JSON.stringify({ model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    const g = new AnthropicGateway({ api_key_env: "TEST_ANTHROPIC_KEY" });
    const req = { system: "s", user: "u", model: "claude-haiku-5-5", maxTokens: 10, temperature: 0.2, reasoning: { effort: "medium" } } as any;
    expect((await g.call(req)).text).toBe("ok");
    expect(bodies.map((b) => !!b.output_config)).toEqual([true, false]);
    expect(bodies[1].temperature).toBe(0.2);
    await g.call(req);
    expect(bodies.length).toBe(3);
  });
  test("parallel calls each retry when the API refuses a field they all sent", async () => {
    const { AnthropicGateway } = await import("./llm.js");
    process.env.TEST_ANTHROPIC_KEY = "k";
    let refusals = 0;
    globalThis.fetch = (async (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      await new Promise((r) => setTimeout(r, 5));
      if ("temperature" in b) { refusals++; return new Response('{"error":{"message":"`temperature` is deprecated for this model."}}', { status: 400 }); }
      return new Response(JSON.stringify({ model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    const g = new AnthropicGateway({ api_key_env: "TEST_ANTHROPIC_KEY" });
    const req = { system: "s", user: "u", model: "claude-haiku-5-5", maxTokens: 10, temperature: 0.2 } as any;
    const texts = await Promise.all([g.call(req), g.call(req), g.call(req)]);
    expect(texts.map((t) => t.text)).toEqual(["ok", "ok", "ok"]);
    expect(refusals).toBe(3);
    await g.call(req);
    expect(refusals).toBe(3);
  });
  test("a refusal silences the field for that model only, and is reported once (A1-5)", async () => {
    const { AnthropicGateway } = await import("./llm.js");
    process.env.TEST_ANTHROPIC_KEY = "k";
    const bodies: any[] = [], warnings: string[] = [];
    globalThis.fetch = (async (_u: string, init: any) => {
      const b = JSON.parse(init.body); bodies.push(b);
      if (b.model === "claude-opus-5-5" && "temperature" in b) return new Response('{"error":{"message":"temperature is not supported"}}', { status: 400 });
      return new Response(JSON.stringify({ model: b.model, stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    const g = new AnthropicGateway({ api_key_env: "TEST_ANTHROPIC_KEY" }, undefined, (m) => warnings.push(m));
    const opus = { system: "s", user: "u", model: "claude-opus-5-5", maxTokens: 10, temperature: 0 } as any;
    const haiku = { ...opus, model: "claude-haiku-5-5", temperature: 0.4 };
    await g.call(opus); await g.call(opus); await g.call(haiku);
    expect(bodies.map((b) => [b.model, b.temperature])).toEqual([["claude-opus-5-5", 0], ["claude-opus-5-5", undefined], ["claude-opus-5-5", undefined], ["claude-haiku-5-5", 0.4]]);
    expect(warnings).toEqual(["claude-opus-5-5 refused temperature; its configured value has no effect in this run. Remove it from the config."]);
  });
  test("the user message carries a cache breakpoint, as the system prompt does (A2-W9)", async () => {
    const { AnthropicGateway } = await import("./llm.js");
    process.env.TEST_ANTHROPIC_KEY = "k";
    let body: any;
    globalThis.fetch = (async (_u: string, init: any) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    await new AnthropicGateway({ api_key_env: "TEST_ANTHROPIC_KEY" }).call({ system: "s", user: "the batch", model: "claude-opus-5-5", maxTokens: 10 } as any);
    expect(body.messages[0].content).toEqual([{ type: "text", text: "the batch", cache_control: { type: "ephemeral" } }]);
  });
});

describe("budget guard (A1-12)", () => {
  test("a model with no price stops the run before any call", async () => {
    const { AnthropicGateway, OpenRouterGateway, Unpriced } = await import("./llm.js");
    process.env.TEST_ANTHROPIC_KEY = "k";
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    const req = { system: "s", user: "u", model: "claude-unknown-1", maxTokens: 10 } as any;
    await expect(new AnthropicGateway({ api_key_env: "TEST_ANTHROPIC_KEY" }).call(req)).rejects.toBeInstanceOf(Unpriced);
    await expect(new OpenRouterGateway({ api_key_env: "TEST_ANTHROPIC_KEY", openrouter_extras: false }).call(req)).rejects.toBeInstanceOf(Unpriced);
    expect(calls).toBe(0);
    expect(new Unpriced("x")).toBeInstanceOf(StopRun);
  });
  test("at the lookup limit the tools stay defined, calls are switched off, and a late call gets an error result", async () => {
    const { AnthropicGateway } = await import("./llm.js");
    process.env.TEST_ANTHROPIC_KEY = "k";
    const bodies: any[] = [];
    globalThis.fetch = (async (_u: string, init: any) => {
      const b = JSON.parse(init.body); bodies.push(b);
      const tool = { model: "m", stop_reason: "tool_use", content: [{ type: "tool_use", id: `t${bodies.length}`, name: "lookup", input: {} }], usage: {} };
      return new Response(JSON.stringify(bodies.length <= 2 ? tool : { model: "m", stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    let looked = 0;
    const r = await new AnthropicGateway({ api_key_env: "TEST_ANTHROPIC_KEY" }).call({
      system: "s", user: "u", model: "claude-haiku-5-5", maxTokens: 10, maxToolCalls: 1,
      tools: [{ name: "lookup", description: "d", parameters: {} }], onTool: async () => { looked++; return { ok: 1 }; },
    } as any);
    expect(r.text).toBe("ok");
    expect(looked).toBe(1);
    expect(bodies.map((b) => [!!b.tools, b.tool_choice?.type])).toEqual([[true, undefined], [true, "none"], [true, "none"]]);
    expect(JSON.parse(bodies[2].messages.at(-1).content[0].content).error).toContain("lookup limit");
  });
});
