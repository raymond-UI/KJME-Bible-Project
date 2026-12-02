# Audit fixes

Tracks every finding from the two audits run before the main work (2026-11-10). Part 1 covered the harness and viewer code; part 2 covered rules, prompts, documents and data. No paid runs until every item marked **gate** is done.

IDs: `A1-n` is part 1 finding n, `A2-Cn` / `A2-Wn` / `A2-Sn` are part 2's critical, warning and suggestion items. Status: `todo`, `doing`, `done`, `wontfix`. Owner: **code** is a change Claude makes and tests; **Raymond** is a ruling only you can make.

When an item is done, set its status, add the commit, and note anything decided in `viewer/DECISIONS.md`.

## Step 1. Mechanical fixes

| ID | Gate | Item | Owner | Status | Commit |
|---|---|---|---|---|---|
| A1-1 | gate | Debate round 2 shows each reviewer its own review (`pipeline.ts:206`). Swap the arguments; test whose review arrives. | code | done | acf20d2 |
| A2-C1 | gate | "art" (the noun) becomes "are" and C4 forces it (EXO.30.25, EXO.30.35, 2CH.16.14, ACT.17.29). Map "art" only as a verb next to "thou". | code | done | acf20d2 |
| A2-C2 | gate | "justifieth" and "sanctifieth" are locked, so "justifies" fails C5 (8 verses). Lock the lemma, allow the regular ending. | code | done | acf20d2 |
| A1-7 | gate | C9 exempts every mechanical tag, so names ending in -eth (Mephibosheth, Ashtoreth; 42 names) lose the name check. Exempt only tokens the tables change; add ordinals ("twentieth") to the stoplist; catch "forgettest"/"dwellest" without "thou"; add a check that flagged -eth/-est forms are gone or logged as kept; extend the tables from the scan. | code | done | acf20d2 |
| A1-3 | gate | Track view shows deleted KJV words as live text when a run's first change id is mechanical (`Doc.tsx:39`; 9 runs in Ruth). | code | done | acf20d2 |
| A1-4 | gate | Viewer saves picks by position; a re-export points them at other wording, and an out-of-range index crashes the card. Store verse, KJV span and wording; re-match on load. | code | done | acf20d2 |
| A2-S1 | | Translator prompt: the question and command sub-bullets sit under `perfect`, not `word_order` (`_translator-base.md:40-44`). | code | done | acf20d2 |

## Step 2. Glossary control

| ID | Gate | Item | Owner | Status | Commit |
|---|---|---|---|---|---|
| A1-2 | gate | Shared glossary approves coordinator entries after 3 uses with no human. Turn off auto-ratification for the shared glossary. | code | done | 8311dfd |
| A2-C4 | gate | Require `applies_when` on new entries; clean `main-glossary.json` by hand (`g-left-stopped`, `g-wherefore-therefore`, duplicates `g-lust-desires`/`g-lusts-desires`, a form with parentheses); put coordinator entries back to proposed. Find why KEEP senses never gain uses. | code + Raymond | done (code and clean); Raymond promotes entries | 8311dfd |
| A2-C7 | gate | A human answer on an escalation is not written to the glossary (`pipeline.ts:414` passes `[]`), so the same question is asked again. Save answers as ratified entries. | code | done | 8311dfd |
| A1-14 | | `glossary_conflict` escalations cannot be resolved (2 on record). Add a resolve path; pause the entry meanwhile. | code | done | 8311dfd |
| A2-W7 | | Glossary warnings are noise: 57 of 63 from `g-which-who` and `g-left-stopped`. Sense-split single-sense seeds ("let", "wherefore", "meat", "suffer"). | code | done | 8311dfd |
| A2-W6 | | Translators' glossary proposals (119) are never read. Show them to the coordinator, or stop asking. | code | done | 8311dfd |
| A1-13 | | Shared files written without lock or atomic rename (`util.ts`, `glossary.ts`, `serve.ts`). Temp file + rename, a lock file, serialised saves. | code | done | 8311dfd |

## Step 3. Review flow

| ID | Gate | Item | Owner | Status | Commit |
|---|---|---|---|---|---|
| A2-C3 | gate | The scorer can veto on meaning alone (7 of 87 candidates the auditor passed). Make its G1 a debate trigger, not a veto. | code | done | 0e43cd8 |
| A2-W1 | gate | Three translators often produce one text (15 of 29 batches identical). De-duplicate before review. | code | done | 0e43cd8 |
| A2-W2 | gate | 18 of 28 debates triggered by artefacts (close scores between identical texts, splits on the mechanical draft, the auditor's unordered list read as a ranking). Fix the triggers. | code | done | 0e43cd8 |
| A1-5 | gate | `temperature` is dropped for every model after one refusal; config values have no effect. Track refusals per model, log once, remove dead settings. | code | done | 0e43cd8 |
| A1-11 | gate | A candidate a reviewer did not judge counts as passing (`pipeline.ts:212`). Require both verdicts, or escalate. | code | done | 0e43cd8 |
| A2-W3 | | Gate G5 is in the rubric but not enforced. Enforce it or drop it as a gate. | code | done | 0e43cd8 |
| A2-W4 | | The mechanical draft joins the pool even when it failed hard checks. Filter it. | code | done | 0e43cd8 |
| A2-W5 | | A translator's doubt about a kept word goes to `notes`, which reviewers ignore. Add a `doubts` list that can escalate. | code | done | 0e43cd8 |
| A2-W9 | | The auditor is ~94% of spend, mostly resent input. De-duplicate and add a cache breakpoint on the user message. | code | done | 0e43cd8 |

## Step 4. Rulings

The sheet is `RULINGS.md`: counts, samples, a recommendation and Raymond's ruling (2026-11-11) for each item.

| ID | Gate | Item | Owner | Status |
|---|---|---|---|---|
| A2-C5 | gate | "unto" → "to" (8,997 uses) was approved by the glossary itself, and the minimalist prompt says keep it. Rule on it; make prompt and glossary agree. | Raymond | done: "to"; glossary ratified, prompt fixed |
| A2-C6 | gate | Common words with no ruling: thereof 908, thus 737, mine 650, spake 587, yea 340, lest 240, save 233, smote 229, begat 225, slew 196, and ~35 more over 30 uses. Claude prepares a sheet with counts, samples and a recommendation; strong past forms (spake, bare, sware, brake, gat, drave, builded, digged) can go in the table. | Raymond (sheet: code) | done: ruled as recommended; past forms in the table, the rest glossary entries |
| A2-C7b | gate | Rule once on the escalate-only words: charity, Holy Ghost, hell, damnation. | Raymond | done: love, Holy Spirit, hell locked, judgment in 4 verses |
| A1-2b | gate | Glossary pre-pass: review the 60 sense templates in `runs/glossary-survey/senses` and import them. | Raymond | done 2026-11-15: 61 files (the 60 plus "unto"), 122 senses, imported into the shared glossary and the seed. Raymond reviewed 15 one by one and accepted Claude's review for the rest |
| — | | Disputed edits from the judge passes: "visited" → "cared for", "first estate" → "first state", "gainsaying" → "opposition", "swelling" → "boastful". | Raymond | done: visited and swelling kept; position (Jude 6), rebellion (Jude 11) |

## Step 5. Runs and the CLI

| ID | Gate | Item | Owner | Status | Commit |
|---|---|---|---|---|---|
| A1-8 | gate | One run id per chapter breaks book-level work (accepted text, consistency pass, occurrences lookup; each export replaces the book's viewer file). One run id per book; reject an export or save whose run differs from the manifest's. | code | done | 7ad72f3 |
| A1-9 | | A stopped run still launches the consistency pass, which never caches (fresh id in its input) and cuts groups to 12 verses. | code | done | 7ad72f3 |
| A1-10 | | Bad `--chapters`, `--book`, `--run` fail silently; a new run without `--config` uses the pilot config; `--mock` can mark a real run's batches accepted. | code | done | 7ad72f3 |
| A1-12 | | Budget guard: an unpriced model costs $0; at the lookup limit `tools` is dropped while tool blocks remain (likely a 400). | code | done | 7ad72f3 |
| A1-6 | | C2 always places a change on the first occurrence of its KJV word ("was" in John 1:1). Prefer the occurrence inside an uncovered hunk. | code | done | 7ad72f3 |
| A1-15 | | Batches can reach twice `max_verses` (310 of 6,737 have 7 to 12). Decide whether 12 is fine and document it, or split. | code + Raymond | done (kept, documented); Raymond may choose a strict cap | 7ad72f3 |

## Step 6. Viewer server and save flow

| ID | Gate | Item | Owner | Status | Commit |
|---|---|---|---|---|---|
| A1-16a | | Server listens on all interfaces, no Origin check, accepts `..` and `--mock` as ids. Bind to 127.0.0.1; validate ids and origin. | code | done | 8b33cd3 |
| A1-16b | | Save is live before any pick, so one click records the model's recommendation as yours. Require a pick per question. | code | done | 8b33cd3 |
| A1-16c | | A failed export after a good resolve leaves the card stuck; show "saved, export failed". | code | done | 8b33cd3 |
| A1-16d | | An open escalation with no questions reads "Decided by the run". | code | done | 8b33cd3 |
| A1-16e | | Italics are dropped inside changed spans. | code | done | 8b33cd3 |

## Step 7. Documents and tidying

| ID | Item | Owner | Status | Commit |
|---|---|---|---|---|
| A2-W8 | Mark unbuilt features as "not built": 9 unread config keys (`batch_api`, `structured_output`, `cache_prefix`…), batch mode, 3 of 4 consistency group types and patches, book lock, sign-off, release, feedback triage, escalation rule 2. Or build batch mode first (largest cost effect). | code + Raymond | done (marked not built); batch mode is Raymond's call | 7e81876 |
| A2-W10 | Re-measure the escalation rate (7 per 100 verses now) after steps 1 to 3. | code | todo: needs the first paid run after the gate |  |
| A2-S2 | Scorer prompt and rubric say to compute the weighted total; the harness says not to. | code | done | 7e81876 |
| A2-S3 | Rule ranges cited as "R1 to R11" / "P1 to P8" though R12 and P9 exist; R12 sits before R11. | code | done | 7e81876 |
| A2-S4 | R9 says "more than 2 words"; C7 uses `max(2, 2 × kjv_words)`. Make them agree. | code | done | 7e81876 |
| A2-S5 | Prompts point to files agents cannot see (`PIPELINE.md`, `reference/REFERENCE.md`, `checks/CHECKS.md`); coordinator frontmatter names `label_map` and `merged_changes`, which do not exist. | code | done | 7e81876 |
| A2-S6 | `SYSTEM.md` and the seed glossary still carry Philippians pilot scope. | code | done | 7e81876 |
| A2-S7 | Root `schemas/*.json` are used by no code and differ from the records. Use them or remove them. | code + Raymond | measured (batches 7/7, candidates 17/35, decisions 6/7 fail); Raymond rules: use or remove | 7e81876 |
| A2-S8 | MAT.6.9 gives "Our Father which are in heaven" before the glossary step; pin an example. | code | done | 7e81876 |
| A1-S1 | `report.ts`: unused `decided` set; an HTML viewer built but never written. | code | done | 7e81876 |
| A1-S2 | `cli.ts` help omits `--book`, `--answers`, `bakeoff`, `auditcheck`. | code | done | 7e81876 |
| A1-S3 | `llm.ts` fetch has no timeout. | code | done | 7e81876 |
| A1-S4 | `viewer/scripts/build.ts` runs `rmSync` on a user-supplied path. | code | done | 7e81876 |
| A1-S5 | Viewer tests still import live `public/data/PHP.json` (Jude already moved to a fixture). | code | done | 7e81876 |
| A1-S6 | The scorer omitted `summary` or `ranking` four times; retry recovered. Watch, or tighten the prompt. | code | done | 7e81876 |
