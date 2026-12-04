#!/usr/bin/env bun
// KJME pilot harness CLI. Run: bun src/cli.ts <command> [options]
import { existsSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { limiter, loadEnv, readJson, waitLock, type Limiter } from "./util.js";
import { loadOsis, bookChapters } from "./source.js";
import { Questions } from "./doubts.js";
import { applyRulings, Glossary, glossaryFile, reviewArgs, reviewLine, rulingsArg, sharedGlossary } from "./glossary.js";
import { Reference } from "./reference.js";
import { Store } from "./store.js";
import { BudgetExceeded, StopRun } from "./agents.js";
import { Unpriced } from "./llm.js";
import { bindRun, missingRun, runTarget } from "./runscope.js";
import { makeCtx, mergedAccepted, openGlossary, refDir } from "./context.js";
import { bibleArgs, bibleBooks } from "./bible.js";
import { runBook, acceptedMap, holdOpenEscalations, openEscalation, answeredCandidate, acceptResolution, answerQuestion, marked, ruleDrift, openConflicts, settleConflict, type PipelineCtx } from "./pipeline.js";
import { driftAnswersArg } from "./drift.js";
import { consistencyPass } from "./consistency.js";
import { writeReport } from "./report.js";
import { exportViewer } from "./viewer.js";
import { bakeoff, loadPilotAccepted, type Variant } from "./bakeoff.js";
import { auditCheck } from "./auditcheck.js";
import { copyFileSync, mkdirSync } from "node:fs";
import { NT_BOOKS } from "./books.js";
import { candidates, vocabulary, importArgs, loadEnglish, pickWords, surveyArgs, surveyWord, type SurveyInput } from "./survey.js";
import { importSenses, readSenseFiles, writeSurvey } from "./prepass.js";

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SYSTEM = resolve(HARNESS, "..");

function args(): { cmd: string; opts: Record<string, string | boolean> } {
  const [cmd = "help", ...rest] = process.argv.slice(2);
  const opts: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) continue;
    const k = a.slice(2), v = rest[i + 1];
    if (v === undefined || v.startsWith("--")) opts[k] = true; else { opts[k] = v; i++; }
  }
  return { cmd, opts };
}

/** Keep the run's config and glossary in its state, so later commands and the viewer export use the same ones. */
function remember(store: Store, configPath: string, glossaryPath: string) {
  store.state.config = relative(HARNESS, configPath);
  store.state.glossary = relative(store.dir, glossaryPath);
  store.save();
}

/** --config, else the config the run was made with, else the pilot config. */
function configFor(opts: Record<string, string | boolean>): string {
  if (opts.config) return resolve(String(opts.config));
  const saved = opts.run ? savedConfig(String(opts.run)) : undefined;
  return saved ? resolve(HARNESS, saved) : join(HARNESS, "pilot.config.json");
}

/** A --run that does not exist yet needs --config, so it never falls back to the pilot's without a word. */
function needsConfig(opts: Record<string, string | boolean>, create: boolean): void {
  if (!opts.config && opts.run && !existsSync(join(HARNESS, "runs", String(opts.run), "state.json"))) throw new Error(missingRun(String(opts.run), create));
}

/** The run's record. Only commands that start work may create one, so a mistyped --run is an error, not an empty run. */
function openStore(runId: string, create: boolean): { store: Store; fresh: boolean } {
  const dir = join(HARNESS, "runs", runId);
  const fresh = !existsSync(join(dir, "state.json"));
  if (fresh && !create) throw new Error(missingRun(runId, false));
  return { store: new Store(dir, runId), fresh };
}
const savedConfig = (run: string): string | undefined => {
  const st = join(HARNESS, "runs", run, "state.json");
  return existsSync(st) ? readJson(st).config : undefined;
};

const ROOTS = { system: SYSTEM, harness: HARNESS };
const runIdFor = (opts: Record<string, string | boolean>, config: any) => String(opts.run ?? config.run_id ?? "pilot");

function loadSource() {
  const srcPath = join(HARNESS, "data", "source", "eng-kjv.osis.xml");
  if (!existsSync(srcPath)) throw new Error("Source text missing. Run: bun src/cli.ts setup");
  return loadOsis(srcPath);
}

function context(opts: Record<string, string | boolean>, create = false) {
  loadEnv(join(HARNESS, ".env"));
  needsConfig(opts, create);
  const configPath = configFor(opts);
  const config = readJson(configPath);
  const { store, fresh } = openStore(runIdFor(opts, config), create);
  const source = loadSource();
  const mock = !!opts.mock;
  const glossary = openGlossary(config, ROOTS, store.path("glossary.json"), mock);
  remember(store, configPath, glossary.path);
  const reference = new Reference(refDir(config, ROOTS), source, () => acceptedMap(store));
  const questions = new Questions(glossaryFile(config.questions?.path, HARNESS, store.path("questions.json"), mock));
  const ctx = makeCtx({ config, store, source, glossary, reference, questions, mock }, ROOTS);
  return { ctx, config, store, source, reference, configPath, mock, fresh };
}

/** glossary-survey: per-word survey and sense templates in runs/glossary-survey/. No model calls. */
function glossarySurvey(opts: Record<string, string | boolean>): void {
  const { ctx, source } = context(opts, true);
  const a = surveyArgs(opts, ctx.config);
  const inp: SurveyInput = { source, vocab: vocabulary(source), ...loadEnglish(resolve(SYSTEM, a.english)), glossary: ctx.glossary.entries, nt: NT_BOOKS };
  const all = candidates(inp, a.min);
  const chosen = pickWords(a.words, all, a.top);
  writeSurvey(resolve(HARNESS, a.out), chosen.map((w) => surveyWord(w, [], inp)), all.length);
  console.log(`Surveyed ${chosen.length} words -> ${resolve(HARNESS, a.out)}/index.md`);
}

/** glossary-import: load reviewed sense files into the glossary this config uses. */
function glossaryImport(opts: Record<string, string | boolean>): void {
  const { ctx, source } = context(opts, true);
  const a = importArgs(opts);
  const r = importSenses(ctx.glossary, readSenseFiles(resolve(HARNESS, a.dir)), source, a.reviewer);
  console.log(`Imported ${r.imported.length} senses; superseded ${r.rejected.length}; ${r.skipped.length} files not yet reviewed.`);
  r.errors.forEach((e) => console.log(`  ! ${e}`));
  process.exitCode = Math.min(1, r.errors.length);
}

/** glossary-review: a person approves or rejects entries in the shared glossary the config names. No run is touched. */
function glossaryReview(opts: Record<string, string | boolean>): void {
  const shared = sharedGlossary(readJson(configFor(opts)));
  const { verdict, ids, by } = reviewArgs(opts);
  const g = Glossary.open(resolve(HARNESS, shared.path), join(SYSTEM, shared.seed), shared.ratifyAfter, false);
  for (const id of ids) console.log(reviewLine(g.review(id, verdict, by, opts.edition === true)));
}

/** A recorded candidate by id, or the escalation's recommended or provisional one. */
function pickedCandidate(store: Store, esc: any, pick: string) {
  const id = pick === "recommended" ? esc.recommended_candidate : pick === "provisional" ? esc.provisional_candidate : pick;
  const cand = store.all("candidates").filter((c) => c.id === id).pop();
  if (!cand) throw new Error(`candidate ${id} not found`);
  return cand;
}

/** The release's first editor, who answers escalations unless --by names someone else. */
const editorOf = (config: any): string => config.release?.editors?.[0] ?? "human-editor";
/** --by, else the release's first editor. */
const byOf = (opts: Record<string, string | boolean>, config: any): string => (typeof opts.by === "string" ? opts.by : editorOf(config));

/** The candidate a resolution accepts: the passage rewritten with --answers, else the --select'ed one. */
function resolution(ctx: any, store: Store, esc: any, opts: Record<string, string | boolean>, by: string) {
  const answers = opts.answers ? JSON.parse(String(opts.answers)) : undefined;
  const cand = answers ? answeredCandidate(ctx, esc, answers, by) : pickedCandidate(store, esc, String(opts.select ?? "recommended"));
  return { answers, cand };
}

/** glossary-rule: a person's rulings on proposed entries in the shared glossary, as the viewer sends them. */
function glossaryRule(opts: Record<string, string | boolean>): void {
  const config = readJson(configFor(opts));
  const shared = sharedGlossary(config);
  const rulings = rulingsArg(opts.rulings);
  const g = Glossary.open(resolve(HARNESS, shared.path), join(SYSTEM, shared.seed), shared.ratifyAfter, false);
  for (const e of applyRulings(g, rulings, byOf(opts, config))) console.log(reviewLine(e));
}

/** Human decision on an escalated batch: --select <candidate id|recommended|provisional>, or --answers '<json>'. */
function resolveCmd(opts: Record<string, string | boolean>) {
  const { ctx, store, source } = context(opts);
  const esc = openEscalation(store, String(opts.batch));
  const by = String(opts.by ?? editorOf(ctx.config));
  const { answers, cand } = resolution(ctx, store, esc, opts, by);
  acceptResolution(ctx, marked(esc, opts.bulk === true), cand, by, (opts.note || undefined) as string | undefined, answers);
  writeReport(store, source);
  console.log(`Resolved ${esc.batch_id} with ${cand.id} (by ${by}).`);
}

/** A person's answer to one doubted word, for every verse it lists: --question <id> --answers '[{verse_id, kjv, wording}]'. */
function answerQuestionCmd(opts: Record<string, string | boolean>) {
  const { ctx, store, source } = context(opts);
  const by = String(opts.by ?? editorOf(ctx.config));
  const r = answerQuestion(ctx, String(opts.question), JSON.parse(String(opts.answers)), by, opts.bulk === true);
  writeReport(store, source);
  console.log(`Answered ${opts.question} in ${r.batches.length} batch(es); glossary ${r.ruled.join(", ")} (by ${by}).`);
}

/** drift-rule: a person's ruling on a consistency drift group, how its form reads in each verse shown. */
function driftRuleCmd(opts: Record<string, string | boolean>) {
  const { ctx, store, source } = context(opts);
  const by = byOf(opts, ctx.config);
  const changed = ruleDrift(ctx, String(opts.group), driftAnswersArg(opts.answers), by);
  writeReport(store, source);
  console.log(`Ruled ${opts.group}: ${changed.length ? `rewrote ${changed.join(", ")}` : "every verse already reads so"} (by ${by}).`);
}

/** Glossary conflicts: list the open ones, or settle one with --id and --pick existing|proposed. */
function conflictsCmd(opts: Record<string, string | boolean>) {
  const { ctx, store } = context(opts);
  const open = openConflicts(store);
  if (!opts.id) return listConflicts(open);
  const esc = open.find((e) => e.id === opts.id);
  if (!esc) throw new Error(`no open glossary conflict ${opts.id}`);
  const pick = conflictPick(opts.pick);
  const by = String(opts.by ?? editorOf(ctx.config));
  const id = settleConflict(ctx, esc, pick, by);
  console.log(`Settled ${esc.id}: ${pick} (${id}), by ${by}.`);
}

function listConflicts(open: { id: string; question: string }[]) {
  for (const e of open) console.log(`${e.id}  ${e.question}`);
  if (!open.length) console.log("No open glossary conflicts.");
}

function conflictPick(pick: unknown): "existing" | "proposed" {
  if (pick === "existing" || pick === "proposed") return pick;
  throw new Error("--pick must be existing or proposed");
}

/** Bind the run to its book and to real or mock models. */
function bindStore(store: Store, book: string, mock: boolean) {
  // Runs made before the flag was recorded: a mock run's calls went through the mock gateway.
  if (Object.keys(store.state.batches).length && store.state.mock === undefined) store.state.mock = store.all("events").some((e) => e.gateway === "mock");
  bindRun(store.state, book, mock);
  store.save();
}

const STOP_FIX = (e: StopRun) => e instanceof BudgetExceeded ? "after raising the budget" : e instanceof Unpriced ? "after adding the model's price" : "once the provider serves calls again";

/** Run `f`; a run this command just made and `f` refused is removed again, so a typo leaves nothing behind. */
function orForget<T>(store: Store, fresh: boolean, f: () => T): T {
  try { return f(); }
  catch (e) { if (fresh) rmSync(store.dir, { recursive: true, force: true }); throw e; }
}

/** The pipeline over the chapters. False when a StopRun ended it: the book is unfinished, so no consistency pass (A1-9). */
async function completed(ctx: PipelineCtx, book: string, chapters: number[]): Promise<boolean> {
  try { await runBook(ctx, book, chapters); return true; }
  catch (e) {
    if (!(e instanceof StopRun)) throw e;
    console.log(`Stopped: ${e.message}. Resume with the same command ${STOP_FIX(e)}; finished batches are kept.`);
    return false;
  }
}

function announce(store: Store, book: string, chapters: number[], mock: boolean, reference: Reference, config: any) {
  console.log(`KJME run ${store.state.run_id}: ${book} chapters ${chapters.join(",")}${mock ? " (MOCK MODEL)" : ""}`);
  console.log(`Reference: greek=${reference.available.greek} hebrew=${reference.available.hebrew} lexicon=${reference.available.lexicon} english=${reference.available.english}. Budget $${config.budget?.max_usd ?? "none"}.`);
}

/** run: the pipeline over a book's chapters, then the book's consistency pass. Resumable: re-run the same command. */
async function runCmd(opts: Record<string, string | boolean>) {
  const { ctx, config, store, source, reference, mock, fresh } = context(opts, true);
  const { book, chapters } = orForget(store, fresh, () => {
    const t = runTarget(opts, config.scope, (b) => bookChapters(source, b));
    bindStore(store, t.book, mock);
    return t;
  });
  announce(store, book, chapters, mock, reference, config);
  const done = await completed(ctx, book, chapters);
  if (done && !opts["skip-consistency"]) console.log(`Consistency pass: ${await consistencyPass(ctx, book)} drift groups judged.`);
  writeReport(store, source);
  console.log(`Spend: $${store.state.spend_usd.toFixed(3)} API, $${(store.state.sub_usd ?? 0).toFixed(3)} subscription (estimate). Report: ${store.path("report.md")}  Viewer data: ${store.path("viewer-data.json")}`);
}

type BibleShared = { config: any; configPath: string; source: PipelineCtx["source"]; glossary: Glossary; reference: Reference; questions: Questions; slots: Limiter };

/** One book of a bible run: its own run record and agents, around the shared glossary, reference and question list. */
async function bibleBook(book: string, store: Store, shared: BibleShared): Promise<boolean> {
  remember(store, shared.configPath, shared.glossary.path);
  bindStore(store, book, false);
  const ctx = { ...makeCtx({ ...shared, store, mock: false }, ROOTS), slots: shared.slots, log: (s: string) => console.log(`[${book}] ${s}`) };
  const done = await completed(ctx, book, bookChapters(shared.source, book));
  if (done) console.log(`[${book}] Consistency pass: ${await consistencyPass(ctx, book)} drift groups judged.`);
  writeReport(store, shared.source);
  console.log(`[${book}] ${done ? "Done" : "Stopped"}. Spend: $${store.state.spend_usd.toFixed(3)} API, $${(store.state.sub_usd ?? 0).toFixed(3)} subscription (estimate).`);
  return done;
}

/** bible: every book in one process (bible.ts). Each book is run `<prefix><BOOK>`; --skip GEN,EXO leaves books out. */
async function bibleCmd(opts: Record<string, string | boolean>) {
  loadEnv(join(HARNESS, ".env"));
  const a = bibleArgs(opts, readJson);
  const source = loadSource();
  const books = bibleBooks(source, a.skip);
  const stores = books.map((b) => openStore(a.prefix + b, true).store);
  const shared: BibleShared = {
    config: a.config, configPath: a.configPath, source, slots: limiter(a.slots),
    glossary: openGlossary(a.config, ROOTS, "", false),
    questions: new Questions(resolve(HARNESS, a.config.questions.path)),
    reference: new Reference(refDir(a.config, ROOTS), source, () => mergedAccepted(stores)),
  };
  console.log(`KJME bible: ${books.length} books, ${a.slots} chapters at once.`);
  // One book's error ends that book, not the run: it is left unfinished for the next pass.
  const done = await Promise.all(books.map((b, i) => bibleBook(b, stores[i]!, shared).catch((e) => { console.log(`[${b}] Error: ${e?.message ?? e}`); return false; })));
  const left = books.filter((_, i) => !done[i]);
  console.log(left.length ? `Unfinished: ${left.join(",")}. Re-run the same command to resume.` : "Every book finished.");
  process.exitCode = left.length ? 2 : 0;
}

/** Commands that write runs, the glossary or the viewer's data: one at a time across the machine. */
const WRITES = new Set(["resolve", "answer-question", "conflicts", "hold", "report", "export-viewer", "glossary-rule", "drift-rule"]);

async function main() {
  const { cmd, opts } = args();
  if (WRITES.has(cmd)) waitLock(join(HARNESS, "runs", "harness-writes"));
  switch (cmd) {
    case "setup": {
      execFileSync("bash", [join(HARNESS, "scripts", "fetch-source.sh")], { stdio: "inherit" });
      if (!existsSync(join(SYSTEM, "reference", "data", "MANIFEST.json")) || opts.force)
        execFileSync("bash", [join(SYSTEM, "reference", "fetch.sh")], { stdio: "inherit" });
      else console.log("Reference library already present (use --force to refetch).");
      return;
    }
    case "preflight": {
      loadEnv(join(HARNESS, ".env"));
      const cfg = resolve(String(opts.config ?? join(HARNESS, "pilot.config.json")));
      const extra = ["--verses", String(opts.verses ?? 104)];
      if (opts.credit) extra.push("--credit", String(opts.credit));
      try { execFileSync("python3", [join(SYSTEM, "tools", "preflight.py"), cfg, ...extra], { stdio: "inherit" }); }
      catch { process.exitCode = 1; }
      // Key and connectivity checks
      for (const [name, env] of [["OpenRouter", "OPENROUTER_API_KEY"], ["Anthropic", "ANTHROPIC_API_KEY"]])
        console.log(`${name} key: ${process.env[env] ? "set" : "MISSING"} (${env})`);
      return;
    }
    case "run": return runCmd(opts);
    case "bible": return bibleCmd(opts);
    case "status": {
      const { store } = context(opts);
      const counts: Record<string, number> = {};
      for (const b of Object.values(store.state.batches)) counts[b.state] = (counts[b.state] ?? 0) + 1;
      console.log(JSON.stringify({ run: store.state.run_id, spend_usd: +store.state.spend_usd.toFixed(3), batches: counts }, null, 2));
      const latestEsc = [...new Map(store.all("escalations").map((e) => [e.id, e])).values()];
      for (const e of latestEsc.filter((e) => e.status === "open"))
        console.log(`open escalation ${e.batch_id} [${e.trigger}]: ${e.question} (recommended ${e.recommended_candidate ?? "n/a"})`);
      return;
    }
    case "resolve": return resolveCmd(opts);
    case "answer-question": return answerQuestionCmd(opts);
    case "conflicts": return conflictsCmd(opts);
    case "hold": {
      // Rebuild the provisional text of open escalations from the record: undisputed edits kept, disputed words held.
      const { ctx, store, source } = context(opts);
      for (const h of holdOpenEscalations(ctx)) console.log(`${h.batch}: built on ${h.base ?? "the mechanical draft"}, ${h.held} change(s) held`);
      writeReport(store, source);
      return;
    }
    case "report": {
      const { store, source } = context(opts);
      writeReport(store, source);
      console.log(`Report: ${store.path("report.md")}  Viewer data: ${store.path("viewer-data.json")}`);
      return;
    }
    case "export-viewer": {
      // A run directory (default runs/<run id>), or any saved record such as ../pilot/philippians-001.
      const srcPath = join(HARNESS, "data", "source", "eng-kjv.osis.xml");
      if (!existsSync(srcPath)) throw new Error("Source text missing. Run: bun src/cli.ts setup");
      const config = readJson(resolve(String(opts.config ?? join(HARNESS, "pilot.config.json"))));
      const runId = String(opts.run ?? config.run_id ?? "pilot");
      const dir = opts.dir ? resolve(String(opts.dir)) : join(HARNESS, "runs", runId);
      if (!existsSync(join(dir, "accepted.json"))) throw new Error(`no accepted.json in ${dir}`);
      const out = resolve(String(opts.out ?? join(SYSTEM, "viewer", "public", "data")));
      const r = exportViewer(new Store(dir, runId), loadOsis(srcPath), out, !!opts.replace);
      console.log(`Viewer data: ${r.file}${r.issues ? ` (${r.issues} display issues; see viewer-verification.json)` : ""}`);
      return;
    }
    case "consistency": {
      const { ctx, config, store, source } = context(opts);
      const n = await consistencyPass(ctx, String(opts.book ?? config.scope?.books?.[0] ?? "PHP"));
      writeReport(store, source);
      console.log(`Consistency pass: ${n} drift groups judged.`);
      return;
    }
    case "auditcheck": {
      // Replay the reference auditor's reviews through another model: --model claude-haiku-5-5 --gateway opencode-anthropic
      const cfgPath = resolve(String(opts.config ?? join(HARNESS, "bakeoff.config.json")));
      const bcfg = readJson(cfgPath);
      const refRun = String(opts.ref ?? bcfg.run_id);
      const runId = String(opts.run ?? "auditcheck-001");
      const runDir = join(HARNESS, "runs", runId);
      mkdirSync(runDir, { recursive: true });
      if (!existsSync(join(runDir, "glossary.json"))) copyFileSync(join(HARNESS, "runs", refRun, "glossary.json"), join(runDir, "glossary.json"));
      const { ctx, store } = context({ ...opts, config: cfgPath, run: runId }, true);
      const model = String(opts.model ?? "claude-haiku-5-5"), gateway = String(opts.gateway ?? "opencode-anthropic");
      const md = await auditCheck(ctx, join(HARNESS, "runs", refRun), loadPilotAccepted(join(HARNESS, "runs", bcfg.from_run ?? "pilot-php-001", "accepted.json")),
        { gateway, model, label: String(opts.label ?? model) }, opts.batches ? String(opts.batches).split(",") : undefined);
      console.log(md);
      console.log(`Spend recorded: $${store.state.spend_usd.toFixed(3)}`);
      return;
    }
    case "glossary-survey": return glossarySurvey(opts);
    case "glossary-import": return glossaryImport(opts);
    case "glossary-review": return glossaryReview(opts);
    case "glossary-rule": return glossaryRule(opts);
    case "drift-rule": return driftRuleCmd(opts);
    case "bakeoff": {
      // Compare translator models on chosen passages: --batches a,b --from <pilot run id>
      const bcfg = readJson(resolve(String(opts.config ?? join(HARNESS, "bakeoff.config.json"))));
      const runDir = join(HARNESS, "runs", String(opts.run ?? bcfg.run_id));
      const from = String(opts.from ?? bcfg.from_run);
      mkdirSync(runDir, { recursive: true });
      // Start from the pilot's glossary, so every model sees the same knowledge.
      if (!existsSync(join(runDir, "glossary.json"))) copyFileSync(join(HARNESS, "runs", from, "glossary.json"), join(runDir, "glossary.json"));
      const { ctx, store } = context({ ...opts, config: resolve(String(opts.config ?? join(HARNESS, "bakeoff.config.json"))), run: String(opts.run ?? bcfg.run_id) }, true);
      const batches = String(opts.batches ?? bcfg.batches.join(",")).split(",");
      const md = await bakeoff(ctx, loadPilotAccepted(join(HARNESS, "runs", from, "accepted.json")), batches, bcfg.variants as Variant[], bcfg.focus ?? {});
      console.log(md.split("\n## Contested")[0]);
      console.log(`Spend: $${store.state.spend_usd.toFixed(3)}. Report: ${store.path("bakeoff.md")}`);
      return;
    }
    default:
      console.log(`KJME harness

  setup                       fetch the KJV source and the reference library
  preflight [--credit 200]    check models, keys and estimated cost
  run [--book RUT] [--chapters 1,2 | 1-3] [--mock] [--run <id>] [--skip-consistency]
                              run the pipeline (resumable: re-run the same command). One run id per book:
                              later chapters resume it. A new --run needs --config.
  status                      batch states, spend, open escalations
  resolve --batch <id> --select <candidate id|recommended|provisional> [--by <name>] [--note <text>]
  resolve --batch <id> --answers '<json>' [--by <name>]
                              answer an escalation's questions: [{verse_id, kjv, wording}], wording null keeps the KJV
  answer-question --question <id> --answers '[{verse_id, kjv, wording}]' [--by <name>]
                              answer a doubted word once, for every verse: wording null keeps it. A form answered
                              alike everywhere is ruled edition-wide, one answered differently by verse per verse
  drift-rule --group <id> --answers '[{verse_id, wording}]' [--by <name>]
                              rule how a drift group's form reads in each verse shown: wording null keeps
                              the KJV word; verses that already read so are left alone
  conflicts [--id <escalation id> --pick existing|proposed [--by <name>]]   list or settle glossary conflicts
  hold                        rebuild open escalations' provisional text: undisputed edits kept, disputed words held
  consistency [--book RUT]    re-run the consistency pass
  report                      rebuild report.md and viewer-data.json
  glossary-survey [--top 50 | --words let,prevent] [--min 1] [--out runs/glossary-survey]
                              no model calls: per word, uses grouped by context, dictionary entries, sense templates
  glossary-import [--dir runs/glossary-survey/senses] [--by <name>]
                              check reviewed sense files and load them into the glossary as ratified
  glossary-review --approve <id,id> | --reject <id,id> --by <name> [--edition] --config main.config.json
                              a person's verdict on shared glossary entries; --edition widens a ruling
                              made on one verse to the whole edition
  glossary-rule --rulings '[{id, verdict: approve|reject|narrow, applies_when}]' [--by <name>]
                              a person's rulings on proposed shared glossary entries; narrow approves an
                              entry only where applies_when says
  export-viewer [--run <id> | --dir <path>] [--out <dir>] [--replace]
                              copy a run's viewer data into the web app (../viewer/public/data); --replace
                              lets a different run take over a book already there
  bakeoff [--batches a,b] [--from <run id>]   compare translator models on chosen passages (bakeoff.config.json)
  auditcheck --model <id> [--gateway <name>] [--ref <run id>] [--batches a,b] [--label <name>]
                              replay the reference auditor's reviews through another model and compare

  Common: --config <path> (default pilot.config.json), --run <id>`);
  }
}

// Bun's fetch honours HTTPS_PROXY natively. Node's ignores it unless NODE_USE_ENV_PROXY=1 is set at startup, so
// under Node with a proxy configured, re-run this process with the flag (corporate or sandbox proxies).
const proxied = !process.versions.bun && (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy);
if (proxied && !process.env.NODE_USE_ENV_PROXY) {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1", NODE_NO_WARNINGS: "1" },
  });
  process.exit(r.status ?? 1);
} else {
  main().catch((e) => { console.error(e?.stack ?? e); process.exit(1); });
}
