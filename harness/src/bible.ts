// A bible run: every book in one process, so they share one glossary and one question list (a second process could
// not lock them). Each book is its own run, resumable like `run`; a fixed number of chapters run at once across books.
import { resolve } from "node:path";
import type { PipelineCtx } from "./pipeline.js";

export interface BibleArgs { configPath: string; config: any; skip: Set<string>; prefix: string; slots: number }

/** bible's arguments: a config with a shared glossary and question list, books to leave out, run prefix, slots. */
export function bibleArgs(opts: Record<string, string | boolean>, readConfig: (path: string) => any): BibleArgs {
  if (typeof opts.config !== "string") throw new Error("give --config main.config.json");
  const configPath = resolve(opts.config), config = readConfig(configPath);
  if (!config.glossary?.path || !config.questions?.path) throw new Error("bible needs a config with a shared glossary and question list");
  const skip = new Set(String(opts.skip ?? "").split(",").map((b) => b.trim().toUpperCase()));
  return { configPath, config, skip, prefix: String(opts.prefix ?? "main-"), slots: Number(opts.slots ?? 24) };
}

/** The books in the source, in its order, less the ones left out. */
export const bibleBooks = (source: PipelineCtx["source"], skip: Set<string>) =>
  [...new Set([...source.keys()].map((id) => id.split(".")[0]!))].filter((b) => !skip.has(b));
