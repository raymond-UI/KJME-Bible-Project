# Pipeline

## Overview

```
ingest → pretag → batch → translate (x3) → check → review (x2) → [debate] → coordinate → glossary → accept
                                              ↑ repair once            ↓
                                                                   escalate → human → accept
after every batch in a book is accepted: consistency pass → lock book → editor sign-off → release
after release: public feedback → triage → reopen → re-run affected verses → next release
```

Code runs the stages in **bold** below. Agents run the rest.

### Not built yet

This document describes the whole system. These parts of it are not built, and nothing in the harness does them yet:

- **Waves (batch mode).** Every call goes out one at a time; `inference.anthropic.batch_api` is not read. This is the largest cost saving left.
- **Consistency pass, in part.** Only `divergent_rendering` groups are built; `stale_glossary`, `pronoun_mark` and `boundary_seam` are not. Patches are checked and recorded as `patch_pending_review`, but not sent to the coordinator or applied.
- **Book states.** No book is marked `locked`, `signed_off` or `released`.
- **Release (stage 11)** and **feedback (stage 12)**, including the `feedback-triage` agent and the `public_feedback` trigger.
- **Escalation rule 2.** A G1 disagreement that survives the debate escalates only if the coordinator says so; code does not force it.
- **Config keys no code reads:** `batch.split_on`, `inference.anthropic.structured_output`, `prompt_caching.cache_prefix` and `ttl` (caching is on or off, with a 5-minute cache), `batch_api`, `model_rules` (checked only by `tools/preflight.py`), `reference.agent_network`, `skip_agents_when_mechanical_complete`, `budget.currency`, and the `release` block apart from `editors`. `needs_tools` and `max_prompt_tokens` are read only by `tools/preflight.py`.

## Stages

### Setup (once)

- Run `reference/fetch.sh` and add the English historical sources (`reference/REFERENCE.md`).
- Record `reference/data/MANIFEST.json` as an `event`.
- From here on, agents run with no network access.

### 0. **Ingest** (code)

- **In:** source USFM or JSON.
- **Out:** `verse` records.

Steps:

- Parse each verse into `id`, `text`, `italics` spans and `paragraph_start` (true if a `\p` precedes it).
- Keep LORD/GOD small caps as a flag on the span.
- Normalize whitespace only. Never change characters.

### 1. **Pretag** (code)

- **In:** `verse`.
- **Out:** `verse.pretag[]` and `verse.mechanical`.

Steps:

- Tokenize. Tag each token from `data/archaic-forms.json`, `data/locked-terms.json` and the current glossary.
- For pronouns, record `number`.
- For table-covered forms, record `mandatory_update`.
- Build `mechanical`, the verse with only `mandatory_update` replacements applied, plus its `pronoun_marks`.
- Flag any untabled `-eth` form, or `-est` / `-edst` form with "thou" or "thee" in the verse, as `verb_form` with `mandatory_update: null`. An agent resolves it. A capital mid-sentence is a name and is not flagged.
- Old spellings of the same word come from the spelling table and are applied like the verb table (`spelling`, R10). "an" becomes "a" before a sounded h.
- Flag each subject pronoun ("ye", "thou") that follows its full verb as `word_order` with `mandatory_update: null` and a `note` saying whether it is a question, a command or a wish. The word-for-word swap leaves "call you me"; an agent reorders it (R5), and C12 fails the draft order.
- Flag each "be" + motion participle used as a perfect ("is gone out", "were come"; after "there", the subject may come between) as `perfect`. An agent uses "have" (R5), and C13 fails any left.

### 2. **Batch** (code)

- **In:** a chapter's verses.
- **Out:** `batch` records, valid against `schemas/batch.schema.json`.

Rules:

- Start a new batch at each `paragraph_start`.
- Split paragraphs longer than `config.batch.max_verses`. Split only at a verse whose text ends with `.` `?` or `!`, and never inside a sentence.
  - So `max_verses` is a target, not a cap: a batch runs on to the sentence's end, up to twice `max_verses` (12 at 6). Only a sentence longer than that is cut, at the twelfth verse. In the whole Bible, 310 of 6,737 batches have 7 to 12 verses.
- Merge a batch shorter than `config.batch.min_verses` into its neighbor, unless that would exceed the maximum.
- Context attached to each batch:
  - full KJV chapter text
  - text of the up to 2 previous accepted batches in the chapter (if any)
  - glossary entries whose `kjv_form` appears in the batch, plus their `glossary_version`
  - **preloaded reference:** `lookup.original` for every verse in the batch, plus `lookup.lexicon` for every lemma behind a pretagged or glossary token. Agents with reference access get it in their input, so most batches need no tool calls at all. The `lookup` tool stays available for anything else.

### 3. Translate (agents, parallel)

- **Agents:** `translator-minimalist`, `translator-clarity`, `translator-cadence`.
- **In:** `batch`.
- **Out:** one `candidate` each.

All three run in parallel and do not see each other.

### 4. **Check** (code)

- **In:** `candidate` + `batch`.
- **Out:** `check_report`.

Steps:

- Run every check in `checks/CHECKS.md`.
- **Repair:** if a hard check fails, send the candidate back to its author once, with the report attached. Run the checks again.
- A candidate that still fails is `ineligible`. It is kept for the record.

### 5. Review (agents, parallel)

- **Agents:** `reviewer-scorer`, `reviewer-meaning-auditor`.
- **In:** `batch`, the eligible candidates relabeled `A`, `B`, `C` in a random order per reviewer, and their check reports. The mechanical draft is included as label `M` when it passed the checks.
- **Out:** `review` with `round: 1`.

Each different text is reviewed once. Candidates with identical text are shown as one, under the first by id; the decision records the others in `same_text`, and the coordinator sees their authors and glossary proposals. `M` is left out when a translator wrote the same text.

### 6. Debate (agents, conditional)

Debate runs if any of these hold:

- they disagree on G1, G2 or G5 for a translator's candidate (a split on `M` does not count)
- the scorer's top two weighted totals, which are different texts, differ by less than `config.escalation.score_gap`

The auditor lists the candidates it passes in no particular order, so its list is not compared with the scorer's ranking.

Each reviewer then receives the other's round-1 review and returns a `review` with `round: 2`. There is at most one round (`config.debate_rounds`). No further rounds.

The meaning auditor is the costly reviewer. If it passed every gate on the scorer's leader, and the scorer failed no candidate on G1 or G5 that the auditor passed, it has no objection to settle: only the scorer reconsiders, and the auditor's round-1 review stands as final. Set `config.debate_skip_clear_auditor: false` to always run both. (In the Philippians pilot this would have skipped 9 of 17 auditor round-2 calls; in none of them did the auditor's round 2 change its top choice or any gate.)

### 7. Coordinate (agent)

- **Agent:** `coordinator`.
- **In:** `batch`, candidates (de-anonymized), check reports, all reviews, and the `eligible` list.
- **Out:** `decision`.

The code sets eligibility. A candidate is eligible when it passed the checks and both reviewers judged it in their final round, and no veto stands: G2 from either reviewer, or G1 or G5 from the meaning auditor. The scorer's G1 and G5 failures trigger the debate but do not disqualify on their own.

There are three possible outcomes:

- **`select`:** one eligible candidate wins as-is.
- **`merge`:** the final text is assembled change by change from eligible candidates. The merged text goes back through stage 4. If it fails, the decision becomes `escalate`.
- **`escalate`:** see Escalation below.

### 0. **Glossary pre-pass** (code, then a human; before the main work)

The same KJV word can need different handling in different verses: `let` is mostly "allow", but "hinder" in Exodus 5:4 and Romans 1:13. A single entry per spelling gets this wrong, so the glossary holds **one entry per sense**, each saying when it applies.

1. `glossary-survey` (no model calls) lists candidate words: every Bible Word-Book headword the KJV uses, plus the forms already in the glossary. They are ranked by how many verses the Word-Book cites for an old sense, then by frequency. Everyday function words ("and" = if) are left out unless named with `--words`. For each word it writes:
   - its regular inflections found in the KJV (occupy: occupied, occupieth, occupiers; irregular forms are added by hand);
   - the count, by book and by Testament;
   - the uses grouped by the word just before and just after, with examples (`let us`, `let him`, `was let`);
   - a sample spread across the Bible;
   - the Word-Book and Webster 1828 entries, and the verses the Word-Book cites for the archaic sense, read from its reference list;
   - the glossary entries the form has now;
   - a template, `senses/<word>.json`, prefilled with those entries plus one blank sense, to fill in or delete, so every word is checked for a second sense.
2. A person reads the survey and fills in one sense per distinct use: `sense`, `update` (or `KEEP`), `category`, `applies_when`, `not_when`, pinned `examples` and `exceptions`. They set `"reviewed": true`.
3. `glossary-import` checks each reviewed file and loads it into the shared glossary as `ratified` (`created_in: "pre-pass"`). It refuses a file when:
   - a form has more than one sense and a sense has no `applies_when`;
   - an example or exception is not a verse, or the verse does not contain the form;
   - one verse is pinned to two senses;
   - an id repeats, or belongs to another form.

   A reviewed file replaces the form's entries. Ids it keeps are updated in place (their use counts kept). Active entries it drops become `rejected`, kept for the record.

The work can go word by word over many sittings. Files not yet reviewed are skipped, and the survey never overwrites a template someone has started.

Agents see `applies_when` and `not_when` with each entry. Entries sharing a `kjv_form` are senses: the translator picks the one that fits and cites its id, and check C6 accepts a rendering that follows any of them unless the verse is pinned to one.

### 8. **Glossary update** (code)

- **In:** `decision.glossary_proposals`. The coordinator sees the translators' proposals and writes the final ones.

Steps:

- A proposal with no `applies_when`, or with brackets in its form, is refused and logged (`glossary_refused`). An entry with no sense condition fires on every use of the word.
- An accepted decision counts a use for every entry it cites, and for every glossary sense the text kept (a `KEEP` sense is cited by keeping the word, not by a change).
- **Shared glossary** (`config.glossary.path`, the main work): nothing is ratified without a person. A model's new entry stays `proposed`, and no agent sees it or is checked against it until a person approves it. Seed, pre-pass and hand-written entries become `provisional` on first use. Set `glossary.auto_ratify: true` to override.
- **Approving entries:** `bun src/cli.ts glossary-review --approve <id,id> | --reject <id,id> --by <name> --config main.config.json`. An approved entry is `ratified`.
- **Verse scope:** an entry with `verses` applies only in those verses (what agents see, the pretags, and C5's exemption for a ruled escalate-only term). An entry without the list applies to the whole edition.
- **Per-run glossary** (pilots and tests): a new entry is `provisional`, and one used in `config.glossary.ratify_after_uses` accepted decisions becomes `ratified` (`ratified_by: "auto"`).
- Conflicting proposals (same `kjv_form` and sense, different `update`) hold the existing entry (`held`: uses count, status does not move) and raise a `glossary_conflict` escalation. `bun src/cli.ts conflicts` lists them; `--id <esc> --pick existing|proposed` settles one, ratifying the pick.
- Every write bumps `glossary_version`, goes through a temp file and a rename, and holds `<glossary>.lock` for the life of the process, so two runs cannot overwrite each other.

### 9. **Accept** (code)

- Store `decision.final_verses` as the accepted text for the batch.
- Mark the batch `accepted`.

### 10. Consistency pass (code, then agent, per book; partly built, see Not built yet)

- **Runs when:** every batch in the book is `accepted`.

**10a. Drift grouping (code).** Build one **drift group** per finding, from the accepted change logs:

| Group type | Built from |
|---|---|
| `divergent_rendering` | The same `kjv_form` updated to different texts in different verses, or kept in some and changed in others. |
| `stale_glossary` | Decisions made under an older glossary version whose rendering no longer matches the current entry. |
| `pronoun_mark` | Any mark that differs from its pretag. Fixed by code directly; listed for the record. |
| `boundary_seam` | Sentences that cross a batch boundary. Both sides go in one group. |

Each group carries only the verses involved, their KJV text, their accepted text and the relevant glossary entries. A group is small: well under 100k tokens, so Haiku 5.5 stays at its base rate.

**10b. Judge (agent).**

- **Agent:** `consistency-editor`, one call per drift group. Calls are independent, so they can run in parallel or as one Message Batch.
- **Out:** `patch` proposals, one per affected batch, in the candidate format, or `no_change` with a reason.

Each patch goes through stage 4 (checks), then stage 7 (the coordinator), with the original decision as context. When no patches remain, the book is `locked`.

### 11. **Release** (code, plus human sign-off; not built)

- **Runs when:** the release gates in `PUBLISHING.md` hold for every book in the release.
- **Out:** the release folder described in `PUBLISHING.md`.

Steps:

- Re-run the hard checks on the final text.
- Build the USFM, JSON and plain-text files, the margin and the glossary export.
- Export the full record, and snapshot this folder with a `MANIFEST.json` of content hashes.
- Write the changelog against the previous release.
- Mark the books `released`.

### 12. Feedback (agent, scheduled; not built)

- **Agent:** `feedback-triage`.
- **In:** new `feedback` records per verse, with that verse's published text, margin, decisions and open items.
- **Out:** a triage outcome per feedback item, and a public reply.

A `reopen` outcome:

- creates a new batch for the affected verses only, with the original decision and the feedback argument attached as context
- runs stages 3 to 9 on that batch; the new decision's `supersedes` field names the old one
- sends feedback against a G1 decision, or a ratified glossary entry, to a human editor (escalation trigger `public_feedback`)

Accepted changes wait for the next release. Released text is never edited in place.

## Batch states

```
queued → pretagged → translating → checking → reviewing → debating? → coordinating
       → accepted
       → escalated → resolved → accepted
       → failed (an agent call failed 3 times; retried manually)
```

## Book states (not built)

```
open → all batches accepted → consistency pass → locked → signed_off → released
released → (feedback reopens verses) → revising → locked → signed_off → released (next version)
```

## Escalation

The coordinator escalates when:

1. No candidate is eligible after repair.
2. Reviewers still disagree on a G1 gate after debate and the coordinator cannot settle it (`g1_dispute`). The coordinator raises this one; code does not check for it. The auditor's G1 failure already makes a candidate ineligible; the scorer's is advice the coordinator weighs.
3. The coordinator's `confidence` is below `config.escalation.min_confidence`.
4. A change touches an `escalate_only` term, or a translator marked a sense as `uncertain`.
5. A translator's doubt on a word the accepted text keeps is backed by something (`doubt_question`, non-blocking, below).
   A blind judge finds an error in an accepted text a second time (`judge_error`, below).
6. A merged text fails checks.
7. A `glossary_conflict` is raised.
8. Public feedback argues against a G1 decision or a ratified glossary entry (`public_feedback`).

Each escalation carries one fixed `trigger`: `no_eligible`, `g1_dispute`, `low_confidence`, `escalate_only_term`, `uncertain_sense`, `merge_failed_checks`, `merge_new_wording`, `invalid_selection`, `doubt_question`, `judge_error`, `glossary_conflict` or `public_feedback`. The code maps any other name the coordinator gives onto these by meaning, else `coordinator`.

When the code raises the escalation itself, it still writes a question a human can answer and a `disputed` list:
- `uncertain_sense`: one question per uncertain change, naming the verse, the KJV words and the proposed update.
- `doubt_question`: a doubt never holds a batch; the batch is accepted. Doubts come from the winner and the candidates with the same text, or for a merge from every eligible candidate, and only count while the text keeps the word. Each goes to one question list shared by every main run (`config.questions.path`), keyed by the roots of the doubted words, so "ass", "asses" and "and our asses" are one question, and "after his kind" meets "after their kinds" (`harness/src/doubts.ts`; `scripts/rekey-questions.ts` merges an existing list):
  - a person's ratified KEEP entry for the words settles it;
  - an open question on the same words takes the verse, with no new escalation;
  - a doubt that is backed opens the question: another translator changed or also doubted the words, a reviewer names them in an objection or on a failed gate (a note that passes the word does not count), or a glossary entry that changes them exists;
  - otherwise it is noted, and the third note on the same words opens the question with every noted verse in it.
  - the viewer shows each question as one card listing every verse (not inside a batch's decision, so a held batch's own question is never hidden behind it). The person keeps the word everywhere, changes each form everywhere, or answers verse by verse when a verse uses it in another sense (`bun src/cli.ts answer-question`). A form answered alike in every verse becomes an edition-wide ruling, adopting the model's matching proposal if there is one, and later doubts on it are settled; a form answered differently by verse is ruled per verse. A change is written into each batch's accepted text and checked like any human answer.
  A person answers each question once, for every verse it lists. The opening batch carries a non-blocking escalation; every doubt is in `record/doubts.jsonl`.
- `judge_error`: `bun scripts/judge-gate.ts --run <dir>` has a blind judge read each accepted batch against the KJV. A batch with an error goes back to the queue once, and its translators and coordinator see the findings (`judge_feedback`); resume the run to redo it. An error after that retry escalates the batch.
- `low_confidence`: built from the coordinator's `doubts`, the words it said it was unsure of. A coordinator that is unsure must name them; with none, the question asks about the text as a whole.

An escalation record contains:

- one specific question for the human
- the options to choose from, each tied to a candidate or a change
- the coordinator's recommendation
- `disputed`: the words the question is about, each as a verse id and its KJV wording

Until the human answers, the batch carries **provisional text**, so one open word does not undo the rest of the batch:

1. Start from the coordinator's recommended candidate if it passed checks; otherwise use the reviewers' top-ranked candidate, the auditor's ranking first.
2. Keep every change in it except the held ones. A change is held when:
   - it touches a `disputed` word (for older records with no `disputed` list, a word quoted in the question within `focus_verses`)
   - the translator marked it `uncertain`
   - a final-round reviewer's change comment `disagree`s with it (an `alternative` does not hold it)
   - a failing gate note in the form `<verse id>: <span>: rule` names it and says it fails
3. Held changes go back to the mechanical draft's wording. If a reviewer failed a gate and no note pins it to any span, every change in the focus verses is held.
4. The provisional text goes through stage 4. Any verse that still fails falls back to the mechanical draft.

The escalation record lists the `held` changes and the reason for each, with `provisional_candidate` and `provisional_base`. `bun src/cli.ts hold` rebuilds the provisional text of a run's open escalations from the record, with no model calls.

The human answers in a `decision` with `outcome: select | merge`. Each answer on a word is written to the glossary as `ratified` (`glossary_ruled` in the log), scoped to the verse it answered: it joins a person's earlier ruling with the same rendering (adding the verse), or a new entry is made. Other entries are not changed, so a model's proposal is not ratified by an answer on one verse. The same question is not asked again in that verse, and there C5 accepts a change to an escalate-only term that follows the ruling. In any other verse the term still goes to a person, until the ruling is widened with `glossary-review --approve <id> --edition`.

## Waves (optional: Anthropic batch mode; not built)

With `config.inference.anthropic.batch_api.enabled: true`, the Anthropic-hosted stages run in **waves** rather than per batch, at half price:

1. Run stages 0 to 4 for every batch in a chapter, or a whole book, as usual.
2. **Wave A:** submit every round-1 meaning-auditor call as one Message Batch. Scorer calls go to OpenRouter in parallel.
3. Compute which batches need debate, and submit their round-2 calls as **Wave B**.
4. **Wave C:** submit every coordinator call as one Message Batch.
5. Continue from stage 8 for each batch as its results arrive.

Rules for batch mode:

- **Single-turn only.** Tool calls are disabled. Agents rely on the preloaded reference in the batch input. A call that needs more evidence returns `"needs_lookup": [...]` instead; the orchestrator runs those lookups and resubmits the call in the next wave.
- **Glossary staleness.** Every batch in a wave sees the glossary version from when the wave was built. Drift is caught by the consistency pass, as with parallel batches.
- **Latency.** Message Batches finish within 24 hours, usually much sooner. Use batch mode for full-book runs, and the normal per-batch mode for the pilot, where fast iteration matters more than cost.

## Concurrency

- Batches within a chapter may run in parallel, up to `config.parallel_batches`.
- Each batch records the `glossary_version` it was given.
- Parallel batches can propose the same new entry. Identical proposals merge. Different proposals conflict.
- Decisions made under an older glossary version are listed for the consistency pass, so drift is fixed in one place at book level.

## Cost

Agent calls per batch:

| Stage | Calls |
|---|---|
| Translate | 3 |
| Repair | 0 to 3 |
| Review | 2 |
| Debate | 0 or 2 |
| Coordinate | 1 |
| **Total** | **6 to 11** |

Rough scale:

- **Philippians** (104 verses): about 25 batches, about 200 calls.
- **Full KJV** (31,102 verses): about 6,500 batches, about 50,000 to 70,000 calls.

`config.budget.max_usd` stops the run cleanly when spend crosses the limit. In-flight batches finish; new ones do not start.

**Optional saving:** with `config.skip_agents_when_mechanical_complete: true`, a batch skips straight to the coordinator when the mechanical draft has no untagged archaic tokens and no glossary misses. Keep it `false` for the pilot, so we learn how often the agents improve on the mechanical draft.

## Pilot

- **Book:** Philippians (`PHP`), 4 chapters, 104 verses.
- **Why Philippians:** it is short, and it contains the classic hard cases:
  - "careful" (4:6), which means *anxious*
  - "communicate" (4:14–15), which means *share*
  - "bowels" (1:8, 2:1), which means *affection*
  - "conversation" (1:27; 3:20), which means *conduct*, and is debated in 3:20
  - "betwixt" (1:23)

### Measure

| Metric | Why |
|---|---|
| Cost per verse | Projects the full-run cost. |
| Reviewer agreement rate, round 1 and after debate | Shows whether debate earns its cost. |
| Escalations per 100 verses, by trigger | Shows how much human time a full run needs. |
| New glossary entries per 100 verses, per chapter | It should fall. If it does not fall, a full run will drift. |
| Win share by translator, and how often `M` wins | Shows whether three translators are worth it. |
| Consistency-pass patches per book | Shows how much drift survives the glossary. |

### Scale only when

- escalations are under 10 per 100 verses, and
- new glossary entries per 100 verses are falling chapter over chapter, and
- the consistency pass leaves no G1 failures.
