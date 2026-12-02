// What a run is made of: its gateways and agents around a glossary, a reference library and a question list.
// Kept out of cli.ts so the pieces a bible run shares across books can be built once and tested.
import { join, resolve } from "node:path";
import { Agents } from "./agents.js";
import type { Questions } from "./doubts.js";
import { Glossary, glossaryFile } from "./glossary.js";
import { AnthropicGateway, ClaudeCodeGateway, MockGateway, OpenRouterGateway } from "./llm.js";
import { mockRespond } from "./mock.js";
import { acceptedMap, type PipelineCtx } from "./pipeline.js";
import type { Reference } from "./reference.js";
import type { Store } from "./store.js";
import { readJson } from "./util.js";

export interface Roots { system: string; harness: string }

const OPENCODE = "https://opencode.ai/inference/go";

/** OpenCode Go: one key, two wire formats depending on the model. A flat subscription, so no per-call price. */
function openCode(inference: any) {
  const oc = inference.opencode ?? {};
  return { subscription: true, ...oc, base: oc.base_url ?? OPENCODE, api_key_env: oc.api_key_env ?? "OPENCODE_GO_API_KEY" };
}

/** Every gateway a config's agents may name. */
function gatewaysFor(inference: any) {
  const { base, ...oc } = openCode(inference);
  return {
    openrouter: new OpenRouterGateway(inference.openrouter ?? {}),
    anthropic: new AnthropicGateway(inference.anthropic ?? {}),
    "opencode-anthropic": new AnthropicGateway({ ...oc, base_url: `${base}/anthropic/v1`, bearer: true }, "opencode-anthropic"),
    "opencode-openai": new OpenRouterGateway({ ...oc, base_url: `${base}/openai/v1`, openrouter_extras: false }, "opencode-openai"),
    // Claude Code: pipes each call into a headless `claude -p` on the local login.
    "claude-code": new ClaudeCodeGateway(inference["claude-code"] ?? {}),
    mock: new MockGateway(mockRespond),
  };
}

/** The run's glossary: the config's shared one, else the run's own. A shared glossary binds every later run, so
 * nothing in it ratifies without a human unless the config says so. */
export function openGlossary(config: any, roots: Roots, perRun: string, mock: boolean): Glossary {
  const g = config.glossary ?? {};
  const path = glossaryFile(g.path, roots.harness, perRun, mock);
  return Glossary.open(path, join(roots.system, g.seed ?? "data/glossary.seed.json"), g.ratify_after_uses ?? 3, g.auto_ratify ?? path === perRun);
}

export const refDir = (config: any, roots: Roots) => resolve(roots.system, config.reference?.path ?? "reference/data");

/** What every book of a bible run has accepted so far, for lookups of a word's other verses. */
export const mergedAccepted = (stores: Store[]) => new Map(stores.flatMap((st) => [...acceptedMap(st)]));

export interface CtxParts { config: any; store: Store; source: PipelineCtx["source"]; glossary: Glossary; reference: Reference; questions: Questions; mock: boolean }

export function makeCtx(p: CtxParts, roots: Roots): PipelineCtx {
  const agents = new Agents({ systemRoot: roots.system, harnessRoot: roots.harness, config: p.config, gateways: gatewaysFor(p.config.inference ?? {}), store: p.store, reference: p.reference, mock: p.mock });
  return {
    config: p.config, store: p.store, agents, glossary: p.glossary, reference: p.reference, source: p.source, questions: p.questions,
    tables: readJson(join(roots.system, "data", "archaic-forms.json")),
    locked: readJson(join(roots.system, "data", "locked-terms.json")),
    log: (s) => console.log(s),
  };
}
