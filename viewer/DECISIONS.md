# Viewer decisions

## 2026-11-10 · Decision card rebuilt around the disputed words
Pass: [reviews/decision-card-pass.md](reviews/decision-card-pass.md)

- Layout, L4/L6: the boxed option cards with letter badges are gone. Each disputed span is one question: the verse
  shown once with the span marked, then plain radio rows.
- C2: the card header shows the quoted disputed words and the verse ref, not the long question.
- Choices are the words alone: keep the KJV wording, each distinct wording once (with who backs it), reviewers'
  short alternatives, and an "Other wording" field. The recommended choice is picked until the reader picks.
- Objections show only under the picked row.
- Edits nobody disputed fold into "N settled edits", closed by default.
- One primary action: "Save decision" writes the answers into the run through the dev server (this machine only)
  and re-exports the book. The static viewer shows "Copy decision" instead. The button stays disabled until
  every question has an answer.
- Picks are kept in the browser per run until saved.
- Motion: only the marked span animates, 150ms ease-out, off under prefers-reduced-motion.
- No em dashes in the card's copy.

## 2026-11-10 · Copy and layout pass over the rest of the viewer
Pass: [reviews/viewer-pass.md](reviews/viewer-pass.md)

- C3: "Review" pill in the top bar cut.
- C8: the rail header shows "N checks left" and the bar; "N of M edits" moved into the bar's accessible label.
- L6: tier steps lose their numerals; a done tier shows ✓.
- Tier help shortened to one instruction each; a finished tier says "All checked here."; "Show N checked" in sentence case.
- "Your call" on check cards replaced by "Decided by <name>": it appeared on edits the editor never decided.
- A and F key hints show on hover or keyboard focus only; the buttons carry aria-keyshortcuts.
- Footer: "Decisions · N open" (or "All decided"), hidden when a book has none. The decisions list header reads
  "Checks" with a chevron (C6) and "N open".
- An open passage no longer tints each waiting verse inside its own tint.
- View menu: "Text" label and the views' restating subtitles cut (C1, C7); "Original" keeps "KJV 1769".
- More menu: the glossary subtitle cut (C7). Run details: bars labelled "Passages won"; verification and storage
  sentences shortened.
- Books menu: eyebrow and the export hint cut (C1, C3); rows plain, the current book tinted (L4).
- Motion: opacity and progress transitions ease-out, 250ms or less; key hints fade in 150ms; reduced motion respected.

## 2026-11-10 · Rule codes explained in place
- Rule codes that models cite (R4, P1, G1, S2) in reasons, evidence, rationales and objections are now dotted links.
  Hover, focus or tap shows the rule's title and its first lines, read from SYSTEM.md, rules/update-rules.md and
  rules/rubric.md at export. Fades in over 120ms with ease-out, with no animation under reduced motion; Escape or scrolling closes it.
- Evidence from the 1611 dictionaries read "undefined: undefined": the export summarised dictionary hits as verse
  hits. It now names the source and clips the entry.

## 2026-11-10 · Judge patterns fixed in the pipeline, not per verse

The blind judge pass (runs/judge-main-1) found three patterns that would repeat in every book. Each is now handled where it starts.

- **Word order around "you".** The pronoun swap is word for word, so "call ye me" became "call you me". Pretag now tags a subject pronoun after its full verb as `word_order` (question, command or wish), the translators reorder it per R5, and new check C12 fails any inverted pair left. A command may drop its subject ("remember the words"); the number mark moves to the verb, so P4 still holds (C3 allows this one case). Over the whole KJV it tags 945 places; a 3% sample was right in 29 of 31 before two more exclusions.
- **Old spellings.** Spellings of the same word are a lookup, not a judgment, so they moved from glossary entries to a spelling table applied by code (R10): intreat, stedfast, stablish, shew and 45 more, plus "an" to "a" before a sounded h. The two `KEEP` rulings for "Intreat" and "stedfastly" in the shared glossary are rejected; a backup is at /tmp/main-glossary.backup.json.
- **Old grammar with a modern meaning.** Sense-split glossary entries, each with a `KEEP` sense beside it so ordinary uses do not warn: agentive "of" → "by", neuter "his" → "its", "should" → "would", "which" → "who", indicative "be" → "are", "looking for" → "waiting for", "were come" → "had come", "is come" → "has come", "how that", "have compassion of", "turn again", "having not", "to night" / "to morrow" / "to day". R5 now lists what is always fixed, what follows the persona's threshold, and what is never done.
- **Shared glossary.** Seed entries added after a glossary was made now join it when it opens, so the main runs get them. Existing rulings win on the same id.

Replaying the accepted Ruth 1 and Jude text through the new checks flags exactly the judge's cases: "return you", "call you" and "remember you" (C12), and "Intreat" and "stedfastly" (C4).

## 2026-11-10 · Second round from the judge (runs/judge-main-3)

- **Perfects formed with "be".** "is gone out", "is gone back" and "there are certain men crept in" were left, since the glossary only knew "is come" and "were come", and its phrase match cannot reach across "certain men". Pretag now tags "be" + a verb of motion as `perfect`, and new check C13 fails any left. "gone" counts only before a direction ("my strength is gone" is still modern); "returned", "passed" and "grown" are left out as often passive or adjectival. Over the whole KJV it tags 757 places.
- **In-law hyphens.** "daughter in law" and five more relations → hyphenated, as glossary spellings.
- **"which" for angels.** The "which" → "who" sense now names any personal being: God, angels, spirits, devils.
- **Words the judge flagged.** Sense-split entries for "stay" (remain / refrain / rely on), "unawares" (without knowing / unnoticed), "sensual" (bodily / natural, for psychikos), plus "dignities" → "glorious ones", "lasciviousness" → "lewdness", "because of advantage" → "for the sake of gain". "feasts of charity" stays with a human: "charity" is escalate-only.
- **Viewer tests.** They read public/data/JUD.json, so exporting a new Jude run broke three of them. They now read a fixed copy of run main-jud in src/fixtures.

Replaying the current Ruth 1 and Jude text flags exactly the judge's three be-perfects (C13), and the new entries are found in each verse the judge named.

## 2026-11-11 · Audit step 1: mechanical fixes (AUDIT-FIXES.md)

- **Debate round 2 (A1-1).** Each reviewer was shown its own review as "the other reviewer's". It now gets the other one, in its own labels.
- **"art" the noun (A2-C1).** "the art of the apothecary" and "graven by art" were turned into "are", and C4 forced it. "art" after "the", "an", "by", "of" or a possessive is now left alone by pretag and C4.
- **Locked words keep their stem, not their ending (A2-C2).** "justifieth" and "sanctifieth" were locked, so "justifies" failed C5 in 8 verses. The lock now covers the word; the ending is updated from the verb table (R2).
- **Verb table from the whole KJV (A1-7).** Pretag flagged 3,550 untabled -eth / -est forms for the agents, and missed -est forms with no "thou" in the verse ("forgettest", "dwellest"). The tables now hold 332 second-person and 611 third-person forms, generated against a word list and checked by hand (doubled consonants, -ies, strong pasts, adjectives such as "the meetest" kept out). Strong pasts that are themselves old ("sware", "brake", "builded", "digged") are left for the step 4 ruling. The ordinals ("twentieth") and adjectives ("eldest", "tempest") joined the stoplist. Four flags remain in the whole text. C9 now exempts only tokens a table changes, so names ending in -eth (Mephibosheth, Ashtoreth) keep the name check, and the flag condition no longer tags a capital mid-sentence. A flagged form left unchanged is a C4 warning.
- **Track view (A1-3).** A run whose first change id was mechanical showed deleted KJV words as live text. It now opens the first change with a card, and a deleted run with no card is still struck through.
- **Saved answers (A1-4).** Picks were saved by question and choice position, so a re-export could point them at other wording, and an out-of-range index crashed the card. They are now saved by verse, KJV words and chosen wording, and found again on load; a pick that no longer matches is dropped. Picks saved in the old format are ignored.
- **Translator prompt (A2-S1).** The question and command sub-bullets are back under `word_order`.

## 2026-11-11 · Audit step 2: glossary control (AUDIT-FIXES.md)

- **No self-ratification on the shared glossary (A1-2).** `runs/main-glossary.json` approved coordinator entries after three uses with no person. The shared glossary now ratifies nothing by itself: a model's new entry stays `proposed`, and seed, pre-pass and hand-written entries become `provisional` on first use. Per-run glossaries (pilots, tests) still auto-ratify; `glossary.auto_ratify` overrides either way.
- **New entries need a sense condition (A2-C4).** A proposal with no `applies_when`, or with brackets in its form, is refused and logged. An entry with no condition fired on every use of the word: `g-left-stopped` raised 28 warnings on ordinary "left".
- **Why KEEP senses never gained uses (A2-C4).** A kept word has no change to cite its entry, so only change senses were ever counted. An accepted decision now also counts every glossary sense the text kept.
- **Shared glossary cleaned by hand (A2-C4).** Backed up first. Undone: the auto-ratification of `g-unto-to` and `g-wherefore-therefore` (both back to `provisional`; "unto" waits for Raymond's ruling). Every coordinator entry is back to `proposed`, with `applies_when` and `not_when` written from its sense. Merged: `g-lusts-desires` into `g-lust-desires`, and the bracketed "make a difference (between)" with "making a difference" into one entry. Rejected: seven verb-form entries the tables now cover. "visited" and "swelling" are marked disputed for step 4.
- **Sense splits (A2-W7).** The seed entries for "let", "suffer" and "meat" got `KEEP` siblings, and all of them plus both "wherefore" senses got `applies_when` and `not_when`. The shared glossary got `KEEP` siblings for "left", "ought", "seeing", "moved" and "visited". C6 now counts every sense of a word once one is active, so a word kept in its ordinary sense no longer warns; only an active entry pins a verse.
- **Answers become rulings (A2-C7).** A person's answer on an escalation was not written to the glossary, so `main-jud-b` asked "charity" again. Each answer is now entered as `ratified` (a matching entry is ratified, or a new one is made), and C5 accepts a change to an escalate-only word that follows a person's ruling.
- **Glossary conflicts can be settled (A1-14).** A conflict holds the existing entry (uses count, status does not move). `bun src/cli.ts conflicts` lists them and `--pick existing|proposed` settles one.
- **Translator proposals reach the coordinator (A2-W6).** The translators' 119 dropped proposals are now in the coordinator's input, and both prompts ask for `applies_when` and `not_when`.
- **Safe writes (A1-13).** JSON files are written to a temp file and renamed. The glossary holds a lock file for the life of the process, taking over a dead one. The viewer server queues saves, so two answers cannot export at once.
- **Fixed on the way.** Seed entries counted as model-written, so on the shared glossary they would never have become `provisional`. Only entries made by a decision (`D-...`) count as a model's now.

## 2026-11-11 · Audit step 3: review flow (AUDIT-FIXES.md)

- **The scorer no longer vetoes on meaning (A2-C3).** Of 87 candidates, the Haiku scorer alone failed 7 that the Opus auditor passed, all on "a modern reader could misread a kept word". G1 and G5 now disqualify only from the meaning auditor. The scorer's failures open the debate, and the auditor no longer rests when the scorer failed a candidate it passed, so the auditor always answers them.
- **Identical texts are reviewed once (A2-W1).** In 15 of 29 batches all three candidates were identical. Each distinct text now goes to review once, under the first candidate by id. The decision records the others in `same_text`, and the coordinator sees their authors and their glossary proposals. The personas are unchanged for now; temperature cannot help (below).
- **Debate triggers (A2-W2).** Dropped: a split on the mechanical draft, and "top choices differ", which read the auditor's unordered list as a ranking. The auditor's list is no longer passed on as a ranking. Gate splits now cover G1, G2 and G5; close scores can only be between different texts.
- **Temperature (A1-5).** One refusal dropped temperature for every model on the gateway. Refusals are now tracked per model and reported once. The run record shows `claude-haiku-5-5` refusing temperature as deprecated, so the six Haiku temperature settings in `main.config.json` never applied and are removed. Opus keeps its 0.0; the log says if it refuses.
- **Unjudged candidates (A1-11).** A candidate a reviewer left out of its final review counted as passing. It is now not eligible, and the coordinator is told which.
- **G5 enforced (A2-W3).** The check report now carries G5 (fails when C6 is hard). The auditor fails G5 when a C6 warning shows a sense that does not fit, and that disqualifies, as G1 does.
- **Mechanical draft (A2-W4).** It joins the pool only when it passed the checks, and not when a translator wrote the same text.
- **Doubts (A2-W5).** A translator unsure about a word it kept had only `notes`, which reviewers ignore. Translators now list such words in `doubts`. Reviewers see them, and if the accepted text keeps the word the batch escalates with the translator's question (`translator_doubt`). R4, R11 and the translator prompt say so.
- **Auditor input cost (A2-W9).** The user message now carries a cache breakpoint, as the system prompt does, so the tool turns that resend it read it from cache. With de-duplication, the auditor also sees fewer copies of the same text. The saving is not measured yet; no paid calls were made.


## 2026-11-11 · Audit step 5: runs and the CLI (AUDIT-FIXES.md)

- **One run per book (A1-8).** A run records its book, and `run` refuses another book on it; later chapters resume the same run. Runs made before read their book from their batch ids. `export-viewer` will not replace a book with a different run's unless given `--replace`, and the viewer server refuses (409) a save from a page built on a run it no longer holds, so a stale tab cannot put `main-jud` back over `main-jud-b`.
- **Stopped runs (A1-9).** A run stopped by the budget or a usage limit no longer goes on to the consistency pass, and the pass lets a stop through instead of logging it per group. Group ids are fixed by book and form, so a re-run's input is identical and the replay cache answers it. A group over 12 verses is sampled with every rendering in it, and says how many verses it has, instead of the first 12.
- **CLI checks (A1-10).** `--chapters` takes `1,2` and `1-3` and refuses chapters the book does not have; an unknown book is an error. A new `--run` needs `--config`, and commands that read a run refuse one that does not exist instead of making an empty folder. A run records whether it used the mock model; mixing is refused (older runs are read from their events).
- **Budget guard (A1-12).** A model with no price stops the run before its first call, since it would count as $0 and the cap would never trip. The OpenCode gateways are marked `subscription` (flat fee). At the lookup limit the tools stay in the request with tool choice set to none, since dropping them while earlier turns hold tool blocks is refused by the API, and a late call gets an error result.
- **Change placement (A1-6).** C2 placed a change on the first occurrence of its KJV words. It now takes the first occurrence inside an edit no change has claimed ("was" in John 1:1 is the third one).
- **Batch size (A1-15).** Unchanged, and now documented in PIPELINE.md stage 2: `max_verses` is a target. A batch runs on to the sentence's end, up to twice the maximum, so no sentence is split; only a longer sentence is cut. Raymond can choose a strict cap instead, at the cost of splitting sentences.

## 2026-11-11 · Audit step 6: viewer server and save flow (AUDIT-FIXES.md)

- **Server (A1-16a).** The dev server listens on 127.0.0.1 unless `KJME_ALLOW_LAN=1`. A save whose Origin is another site is refused (403), so a page elsewhere cannot post answers to it; a request with no Origin, such as curl on this machine, is let through. Run and batch ids must start with a letter or digit and never hold "..", so neither a path nor a flag such as `--mock` reaches the harness.
- **Picks (A1-16b).** The verse still reads with the recommendation, but no choice is checked and Save stays off until every question has a pick, so one click can no longer record the model's answer as the reader's.
- **Saved, export failed (A1-16c).** The server now tells a failed resolve (500) from a resolve that worked with an export that failed (200, `exported: false`). In the second case the card says the run has the decision and gives the `export-viewer` command, and does not offer Save again.
- **Open with no words (A1-16d).** An open escalation with no questions read "Decided by the run". It now says it is open and gives the `resolve --select` command, since the viewer has no wording to pick. A decided passage with no name reads "Decided".
- **Italics in changes (A1-16e).** A run that is both italic (KJV supplied words) and a change or routine update lost its italics. They are kept now (3 such runs in the exported books).

## 2026-11-11 · Audit step 7: documents and tidying (AUDIT-FIXES.md)

- **Not built (A2-W8).** PIPELINE.md now has a "Not built yet" section, and the headings for stages 11 and 12, waves and book states say so; stage 10 says it is partly built. The section covers batch mode, three of the four consistency group types and their patches, book states and sign-off, release and feedback, and escalation rule 2, which only the coordinator raises. It also lists the config keys no code reads. The `batch_api` notes in the configs say "Not built". Whether to build batch mode before the main work (the largest cost effect) is Raymond's call.
- **Prompts (A1-S6, A2-S2 to A2-S5).** The scorer no longer computes the weighted total; the harness does. Its ranking weighs S1 to S4 as the rubric does, and `ranking` and `summary` are required in both rounds. The reviewer contract repeats that line. Rule ranges read "R1 to R12" and "P1 to P9", and R12 now comes after R11. R9 now gives C7's limit, `max(2, 2 × kjv_words)`. Prompts no longer point to files agents cannot see (PIPELINE.md, reference/REFERENCE.md, checks/CHECKS.md, schemas). The coordinator's frontmatter names `final_verses` and `source`, not `label_map` or `merged_changes`, and its escalation triggers are listed in place.
- **Scope (A2-S6).** SYSTEM.md says the pilot is done and the main work runs one book per run. The seed glossary says its examples come from Philippians and that only a person ratifies shared entries.
- **Root schemas (A2-S7).** Measured only, against main-jud-b: batches 7 of 7 fail (no verses, context, glossary or config), candidates 17 of 35 (proposals without id and status, 4 notes over 1,000 characters), check reports 0 of 35, decisions 6 of 7 (proposals, null `final_verses`, null recommendation). Raymond rules whether to bring them in line and check records against them, or remove them.
- **MAT.6.9 (A2-S8).** A test pins the mechanical draft ("Our Father which are in heaven ... Hallowed be your name"), and the translator prompt shows `g-which-who` making it "Our Father who are in heaven".
- **Code (A1-S1 to A1-S5).** report.ts drops the HTML viewer it built and never wrote. The CLI help lists `--book`, `resolve --answers`, `consistency`, `bakeoff` and `auditcheck`. Model calls time out after 10 minutes and are retried. The viewer build refuses to empty a folder it did not make (it leaves a `.kjme-build` marker). Viewer tests read a fixture copy of PHP.json, not the live file.
- **Escalation rate (A2-W10).** Not re-measured: that needs a real run, which waits until the gate items in step 4 are done.

## 2026-11-11 · Review of the audit fixes (before the step 4 rulings)

- **Rulings keep to their verses.** A person's answer on an escalated verse used to make an edition-wide entry and ratify any matching entry, so one answer on one verse could open a doctrinal word such as charity everywhere, and C5's `followsRuling` honoured it in every verse. An answer now makes an entry scoped to that verse (`verses`), joins only a ruling a person made, and C5 honours it only where it applies. `glossary-review --approve <id> --edition` widens it. Rulings on the sheet are edition-wide unless they list verses.
- **Model entries are hidden until approved.** A coordinator's proposal (`created_in` D-..., no `ratified_by`) no longer reaches translators, pretagging or the consistency pass while it is `proposed`. The 16 such entries in the shared glossary are listed in RULINGS.md section 6. The new command `glossary-review --config main.config.json --approve <ids> | --reject <ids> --by <name>` records the verdict; it needs a person's name.
- **Table typo.** `fretteth` now updates to "frets", not "fretts".
- **Old past forms in the table.** Ten second-person entries (swarest→sware, brakest→brake and eight more) give the old strong past forms. They are listed in RULINGS.md section 2a and are changed with the rulings on those forms.
- **Translator doubts.** The rule that sends an accepted text keeping a doubted word to a person is now a tested helper, `acceptedEscalation`. Its effect on the escalation rate needs a real run.
- **Sheet counts.** Holy Ghost is in 16 books. "Ghost" outside "Holy Ghost" occurs 19 times, by a count against the KJV source; the reviewer counted 20.

## 2026-11-11 · Audit step 4: rulings (RULINGS.md)

- **Raymond ruled every item.** All as recommended, except that 1TI.5.12 joins the "judgment" verses for damnation. The sheet records each ruling.
- **Where the rulings live.** They are glossary entries ratified by Raymond in `data/glossary.seed.json`, committed so a fresh shared glossary starts with them. The shared glossary (`runs/main-glossary.json`, not in git) got the same changes; its earlier copy is `runs/rulings-sheet/main-glossary.before.json`. A verse ruling (Ruth 1:6, Jude 6, 11, 16, the four damnation verses) lists its verses and pins them in `examples`, so C6 fails a candidate that does not follow it.
- **Past forms are code.** spake, sware, brake, builded, digged, gat, drave and holpen are a new `verbs_past` table, applied like the verb tables (R2). "bare" and "begat" are glossary entries because they need a sense or a word choice.
- **Sense pairs.** Words ruled by sense (bare, mine, save, sore, abode, lust) have a changed sense and a KEEP sense, so C6 does not warn on the uses that stay.
- **hell** is locked. charity, Holy Ghost and damnation stay escalate-only. A change that follows the ruling passes C5; in the other damnation verses a change still goes to a person.
- **Interactive sheet.** The rulings were given in a local page (`runs/rulings-sheet`, not in git) that saves each answer to the browser and to `answers.json`.
- **Templates.** Option A: Claude drafts the 60 sense templates, and Raymond reviews each before import. A1-2b stays a gate until then.


## 2026-11-15 · Glossary pre-pass senses imported (A1-2b)

- **61 sense files, 122 senses.** The 60 drafted templates plus "unto", which now has three senses: "to" (the default, from the step 4 ruling), "until" and "for". Each verse picks its sense by `applies_when`; it is not a mass replace.
- **Review page.** A local page (`runs/senses-review`, not in git) showed each sense as before and after verses, with the update inflected to the verse ("assay" to "tried").
- **Who reviewed.** Raymond approved 15 words one by one and agreed with every recommendation, then accepted the rest as recommended after Claude's review pass. `ratified_by` says which: `human:Raymond` or `human:Raymond (accepted Claude's review)`.
- **Claude's review edits.** Phrase senses spell out the whole phrase ("had knowledge of him" to "learned of him", "polled his head" to "cut his hair", "made obeisance" to "paid homage", "make thyself sick" to "pretend to be sick", "worthy of death" to "deserving of death"). "savour" as taste updates to "taste". MRK.12.44 is unpinned from the "living" sense, and the separate "manner of" sense is dropped.
- **Where they live.** The shared glossary (earlier copy at `runs/senses-review/main-glossary.before.json`) and `data/glossary.seed.json`. A1-2b is done.

## 2026-11-15 · Wave 1 dry run: doubts per word, and a judge gate

- **Dry run.** One chapter from each of eight books (GEN 12, LEV 10, JOB 11, PSA 9, ISA 32, MAT 28, ROM 5, REV 1): 161 verses, $9.00, 26 escalations. 12 of them were translator doubts on kept words. A blind judge and an open Fable review found 5 bugs (fixed in 98ebc3b), 9 worth asking and 12 not needed.
- **A doubt no longer holds a batch.** Questions are per word (`runs/main-questions.json`, shared like the glossary). A ruled KEEP entry settles a doubt. It opens a question when something backs it: another translator changed or doubted the word, a reviewer names it in an objection or on a failed gate (not a note that passes it), or a glossary entry changes it. A later doubt on the word joins the open question. Otherwise it is noted, and the third note opens the question. An opened question shows as a non-blocking `doubt_question` escalation.
- **Judge gate.** `scripts/judge-gate.ts` runs the blind judge on accepted batches. An error sends the batch back once with the findings; an error after the retry escalates it (`judge_error`).
- **Not built.** Fable's step 2 (retry when the doubted word is an R5 always-fix or a forms-table item) and "an accepted batch elsewhere treats the word the other way".

## 2026-11-15 · Translate first, review in rounds; the auditor on the subscription

- **Plan.** Translate whole books with the system as it stands, then review in rounds (per-word questions, blind judge sweeps, held batches). Genesis is the pilot that measures cost and question counts.
- **Auditor on the subscription.** In wave 1b the Opus meaning auditor was $8.20 of $9.12. It now runs through the claude-code gateway (headless `claude -p`). Its usage is tallied as `sub_usd`, apart from the API budget, which now covers only the Haiku agents. Temperature cannot be set on that gateway, so the auditor's 0.0 is dropped.
- **Reviewer backing.** A reviewer's note backs a doubt only when it objects or sits on a failed gate. In the first wave 1b try, notes that passed the word ("keeps the KJV meaning, so no G1 failure") opened questions.
