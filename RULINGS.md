# Step 4 rulings sheet

Rulings for audit step 4 (`AUDIT-FIXES.md`). Every item is a gate: no paid run until each one is ruled. Claude prepared the counts, samples and recommendations. **The rulings are Raymond's.** Write yours in the **Ruling** column ("as recommended" is fine), and Claude makes the matching glossary, table and prompt changes.

**How a ruling applies.** A ruling in this sheet applies to the whole edition unless you list verses with it. An answer you give on one escalated verse covers only that verse (it can be widened later with `glossary-review --edition`). Entries a model wrote reach no translator until you approve them: section 6 lists all 16. The harness enters your rulings with `bun src/cli.ts glossary-review --approve <ids> --by Raymond --config main.config.json` (or `--reject`).

Counts are whole-word, case-insensitive matches in the KJV source the harness uses (31,102 verses), with the number of books in brackets. "Covered" means a table, glossary or locked entry already handles the word. Sense splits marked ≈ are pattern counts, close but not exact.

## 1. unto (A2-C5)

**8,997 uses (66 books).** Covered by `g-unto-to` (provisional, 19 uses). The seed set it, auto-ratification approved it, and step 2 put it back to provisional. The minimalist prompt (`agents/translator-minimalist.md:16`) says to keep "unto". The glossary and the prompt disagree, so the translators disagree too.

| Pattern | Uses | With "to" |
|---|---|---|
| said unto | 1,644 | said to |
| even unto | 150 | even to |
| be/is/was … unto (≈) | 94 | "this day shall be unto you for a memorial" → "to you"; "for you" reads better in some |
| unto this day | 88 | to this day |

**Recommendation: "to".** It is the most common archaism in the text, and modern English uses "to" in every one of these places. Agents may use "for" where "to" misreads; that would be a second sense entry (`g-unto-for`), applied case by case. Either ruling needs one edit: ratify `g-unto-to` and drop "unto" from the minimalist's keep list, or mark `g-unto-to` rejected and add a KEEP entry.

**Ruling:**

## 2. Common words with no ruling (A2-C6)

These words have no glossary or table entry, so each batch decides them, and the first coordinator proposal becomes the rule. The test is R3: change a word only if a typical adult reader would not understand it correctly. A KEEP ruling becomes a ratified KEEP entry, so the question stops coming back.

The list comes from a hand-picked set of known KJV archaisms with 30 uses or more (plus a few rarer ones that share a ruling). The glossary survey ranks 1,391 candidates, so a few more may turn up in runs.

### 2a. Old past forms (code table)

A form, not a word choice: one form to one form, applied by code like `hath` → `has` (R2). The audit suggested these go into the table.

| Word | Uses | Sample | Recommendation | Ruling |
|---|---|---|---|---|
| spake | 587 (40) | "And God spake all these words" | spoke | |
| sware | 78 (20) | "the oath which I sware unto Abraham" | swore | |
| brake | 73 (19) | "Jeremiah's neck, and brake it" | broke | |
| builded | 50 (20) | "he builded an altar" | built | |
| digged | 37 (15) | "the well which they had digged" | dug | |
| gat | 20 (10) | "gat him up into the mount" | got (the reflexive idiom stays, R5) | |
| drave | 13 (8) | "he drave out the inhabitants" | drove | |
| holpen | 4 (4) | "they shall be holpen" | helped | |

Ten entries already in the second-person table give the old forms: swarest → sware, brakest → brake, buildedst → builded, diggedst → digged, abodest → abode, hearkenedst → hearkened, smotest → smote, slewest → slew, rentest → rent, girdedst → girded. Whatever you rule for these words also changes those (swarest → swore, and so on). The last five follow your rulings in 2b and 2e.

**Not table words:** "bare" (186) is both the past of *bear* (≈96: "she bare a son", "bare witness") and the adjective ("bare grain"). Recommendation: glossary, verb sense → "bore", adjective KEEP. "begat" (225, 17 books) is not a form change: its modern past is "begot", which is still archaic. Options: "fathered" (one word), "became the father of" (four words; C7 then needs a reason), or KEEP. **Recommendation: "fathered".**

| Word | Recommendation | Ruling |
|---|---|---|
| bare | verb → bore; adjective KEEP | |
| begat | fathered | |

### 2b. Still current English: keep

Each of these is in modern dictionaries with the KJV meaning. "smote" and "slew" are the current past forms of *smite* and *slay*, unlike "spake".

| Word | Uses | Sample | Recommendation | Ruling |
|---|---|---|---|---|
| thus | 737 (41) | "Thus the heavens and the earth were finished" | KEEP | |
| lest | 240 (40) | "lest he put forth his hand" | KEEP | |
| smote / smite | 229 (27) / 125 (28) | "Moses … smote the rock" | KEEP | |
| slew / slay / slain | 196 / 117 / 183 | "Cain … slew him" | KEEP | |
| lo | 165 (34) | "lo, I am with you alway" | KEEP (as `g-behold-keep`) | |
| whosoever | 183 (33) | "whosoever believeth in him" | KEEP | |
| loins | 63 (23) | "gird up thy loins" | KEEP | |
| exceeding / exceedingly | 59 / 39 | "exceeding glad" | KEEP | |
| sojourn | 33 (14) | "to sojourn in the land" | KEEP | |
| henceforth | 33 (21) | "henceforth we should not serve sin" | KEEP | |
| girded | 33 (16) | "girded him with the girdle" | KEEP | |
| begotten | 24 (17) | "only begotten Son" | KEEP | |
| asunder | 21 (13) | "let not man put asunder" | KEEP | |
| hitherto, heretofore, forthwith, whilst, yonder | 19, 8, 10, 10, 7 | | KEEP | |
| nigh | 100 (26) | "the kingdom of God is nigh" | KEEP (alternative: near) | |
| yea | 340 (52) | ≈324 are "yea," meaning *indeed* or *even*; the rest answer *yes* | KEEP, as `g-nay-keep` does for "nay" ("Yea, yea; Nay, nay") | |

### 2c. "there-" and "where-" words

| Word | Uses | Word | Uses |
|---|---|---|---|
| thereof | 908 (49) | whereof | 71 (29) |
| therein | 230 (43) | thereon | 66 (22) |
| wherein | 167 (43) | whereby | 39 (17) |
| wherewith | 110 (34) | therewith | 36 (18) |
| thereby | 21 (13) | thereto | 20 (11) |
| whereupon | 17 (10) | thereunto | 9 (6) |

Readers understand them as stiff, formal English. Replacing the biggest one forces word order changes: "the fruit thereof" → "its fruit". R5 says to leave old grammar that still reads correctly.

**Recommendation: KEEP all of them, as one ruling.** The alternative is to let agents use "of it", "its" or "in which" case by case. That gives about 1,700 small edits, with the reordering R5 avoids.

**Ruling:**

### 2d. Place words

| Word | Uses | Sample | Recommendation | Ruling |
|---|---|---|---|---|
| thence | 145 (26) | "from thence it was parted" | from there ("from thence" → "from there") | |
| thither | 95 (24) | "go thither" | there | |
| whence | 72 (25) | "whence comest thou?" | from where ("from whence" → "from where") | |
| hither | 67 (23) | "come hither" | here | |
| hence | 30 (16) | "depart hence" | from here (KJV "hence" is nearly always about place) | |
| whithersoever | 29 (16) | "whithersoever thou goest" | wherever | |

Readers often mix these up. The glossary already has `g-whither-where` (provisional), so these would make the set consistent.

### 2e. Words a reader would miss or misread

| Word | Uses | Sample | Recommendation | Ruling |
|---|---|---|---|---|
| mine | 650 (48) | "mine eyes", "mine own" (≈591 before a vowel or h) | → "my" before a word, as "an" → "a"; standalone "mine" (≈59, "it is mine") KEEP. Glossary sense entry, not a table rule: "is mine; and" must not change. | |
| save | 233 (40) | "save only" = except (≈89 or more) | sense split: *except* → "except"; *rescue* KEEP. Shifted, so R4 applies. | |
| hearken / hearkened | 153 / 81 | "hearken unto my voice" | listen / listened ("hearken unto" → "listen to") | |
| sore | 98 (30) | "sore afraid" (≈33 as an adverb) | adverb → "greatly"; noun KEEP | |
| rent | 66 (21) | "rent his clothes" (≈39 as *tore*) | tore / torn (shifted: modern "rent" is payment, R4) | |
| abode | 69 (19) | "abode there three days" | verb (past of *abide*) → stayed; noun KEEP | |
| howbeit | 64 (21) | "Howbeit when he, the Spirit of truth" | but / however | |
| raiment | 57 (25) | "his raiment was white" | clothing | |
| whoso | 54 (15) | "whoso findeth me" | whoever | |
| wroth | 49 (17) | "Cain was very wroth" | angry | |
| straightway | 42 (9) | "straightway the fountain of her blood" | immediately | |
| nought | 36 (17) | "come to nought", "set at nought" | nothing (idioms: "set at nought" → "despised") | |
| tarried | 32 (13) | | add to the forms of `g-tarry-keep` (KEEP) | |
| kine | 24 (5) | "seven well favoured kine" | cows | |
| victuals | 17 (11) | | food | |
| twain | 17 (8) | "they twain shall be one flesh" | two | |
| privily | 15 (8) | "privily called the wise men" | secretly | |
| oft | 13 (10) | | often | |
| afore / aforetime | 7 / 7 | | before / formerly | |
| haply, naught, fain, anon | 6, 3, 2, 2 | | perhaps, nothing, gladly, at once | |

**Related, also unruled:** outside "Holy Ghost", "ghost" means *spirit*, 19 times, all for a death: "gave up the ghost" (10), "yielded up" (3), "give", "given" and "giveth up" (5), "the giving up of the ghost" (JOB.11.20). Three are the death of Jesus (MAT.27.50, LUK.23.46, JHN.19.30). Recommendation: "the ghost" → "his spirit" or "the spirit" as the clause needs ("gave up his spirit"). That is one word for one, and it matches "Holy Spirit". "Breathed his last" would lose the word "spirit" in those three verses.

| Word | Ruling |
|---|---|
| gave up the ghost | |

## 3. Escalate-only words (A2-C7b)

`data/locked-terms.json` sends every proposed change to these words to a person, but only when a translator happens to propose one. JUD.1.20 "Holy Ghost" was never asked. A ruling made once becomes a ratified glossary entry (step 2 made this work), so each word is asked once, not per batch.

| Term | Uses | Samples | Recommendation | Ruling |
|---|---|---|---|---|
| charity | 28 (12) | "charity edifieth" (1CO.8.1); "feasts of charity" (JUD.1.12) | → love. You already answered this for JUD.1.12 in `main-jud`. The modern word means giving to the poor, so R4 applies. Jude 12: "love feasts" or "feasts of love"; please pick one. | |
| Holy Ghost | 90 (16) | "full of the Holy Ghost" (ACT.6.3) | → Holy Spirit. The KJV itself says "Holy Spirit" 7 times (PSA.51.11, LUK.11.13, EPH.4.30 …), so this keeps the KJV's own term. The modern "ghost" is a dead person's spirit. | |
| hell | 54 (17) | "the lowest hell" (DEU.32.22); "death and hell were cast into the lake of fire" (REV.20.14) | KEEP everywhere, and move it to `locked`. It renders several underlying words, so any change is interpretation (R12: a lookup never justifies moving away). | |
| damnation | 11 (8) | see the list below | KEEP by default; rule on each verse below where the modern sense (eternal punishment) misreads | |

The 11 "damnation" verses: MAT.23.14, MAT.23.33, MRK.3.29, MRK.12.40, LUK.20.47, JHN.5.29, ROM.3.8, ROM.13.2, 1CO.11.29, 1TI.5.12, 2PE.2.3. The two the locked-terms note names are 1CO.11.29 ("eateth and drinketh damnation to himself") and ROM.13.2. **Recommendation:** "judgment" in 1CO.11.29, ROM.13.2 and JHN.5.29 ("resurrection of damnation" → "resurrection of judgment"); KEEP the other eight. A ruling limited to these verses stays limited: in the other eight verses a change to "damnation" still goes to a person. Please mark the verses you want changed:

**Ruling (damnation verses to change):**

## 4. Glossary pre-pass templates (A1-2b)

`harness/runs/glossary-survey/` holds 60 words: those the Bible Word-Book cites most, from 1,391 candidates (cast 541 uses, way 869, make 1,237, let 1,518, evil 621 …). Each has a page of KWIC samples and dictionary entries (`<word>.md`), and a template (`senses/<word>.json`).

**The templates are empty, not drafts.** They hold 61 senses: 60 are blank, and the one filled in is the existing `g-let-hinder`. None is marked reviewed. So "review and import" means writing about 60 sense entries (sense, update, `applies_when`, `not_when`). `glossary-import` only takes templates marked `"reviewed": true`.

| Option | What it takes |
|---|---|
| **A. Claude drafts, Raymond reviews (recommended)** | Claude fills each template from its page (Word-Book and Webster senses, KWIC clusters) and leaves `"reviewed": false`. You read each one, fix it, and set `reviewed`. Only then does it import. |
| B. Raymond writes them | About 60 entries from the pages. |
| C. Import only part now | Take the 20 most used (let, make, way, evil, cast …), and leave the rest to come up in batches. |

**Ruling:**

## 5. Disputed edits from the judge passes

Three judge passes (`runs/judge-main-1` to `-3`) disputed four edits the pipeline accepted. Two of the four are glossary entries now, so they would spread.

| Verse | KJV | Accepted | Judges | Recommendation | Ruling |
|---|---|---|---|---|---|
| RUT.1.6 | "the LORD had visited his people in giving them bread" | "had cared for" (entry `g-visited-cared-for`, proposed, 2 uses) | All three: keep "visited". It is a single act of turning to help, it is read correctly with "in giving them bread", and it is a recurring idiom (GEN.21.1, LUK.1.68). One allowed "attended to". | KEEP "visited"; reject `g-visited-cared-for`. Its `applies_when` would also catch LUK.1.68 and LUK.7.16, and it sits close to the judgment sense ("visited and destroyed them", ISA.26.14), which `g-visited-keep` covers. | |
| JUD.1.6 | "kept not their first estate" | "first state" | Both passes: "first position". "Estate" means rank or domain; "state" reads as *condition*. | "first position". The modern "estate" means property, so it must change (R4); the debate is only over the word. | |
| JUD.1.11 | "perished in the gainsaying of Core" | "opposition" (one run had "contradiction") | Both: "rebellion". "The opposition of Core" can read as opposition *to* Korah. | "rebellion", as a JUD.1.11 ruling only. "Gainsaying" has two other senses: "without gainsaying" (ACT.10.29, *without objection*) and "a disobedient and gainsaying people" (ROM.10.21, *contrary*). Those need their own entries. | |
| JUD.1.16 | "great swelling words" | "great boastful words" (entry `g-swelling-boastful`, proposed) | Both: keep. Still understood as inflated talk; "boastful" narrows it; it breaks the match with 2PE.2.18. | KEEP "swelling"; reject `g-swelling-boastful`. | |

## 6. Glossary entries a model wrote

The coordinator wrote these 16 entries in the Ruth and Jude runs. Each is `proposed`, and since the review fix none reaches a translator until you approve it. Before the fix, translators followed them as if approved. Two are in section 5; three more appear in section 2 (lo, yea, tarried).

| Entry | KJV → update | Applies when | Recommendation | Ruling |
|---|---|---|---|---|
| `g-left-of-left-without` | left of → left without | bereaved: "the woman was left of her two sons" (RUT.1.5) | approve | |
| `g-dwelled-keep` | dwelled → KEEP | the past of "dwell" | approve | |
| `g-visited-cared-for` | visited → cared for | God acting in mercy (RUT.1.6) | reject (section 5) | |
| `g-clave-clung` | clave → clung | cling or hold fast: "Ruth clave unto her"; not "clave the wood" | approve | |
| `g-tarry-keep` | tarry → KEEP | waiting or staying | approve, adding the forms "tarried" and "tarrieth" | |
| `g-nay-keep` | nay → KEEP | "nay" opening an answer | approve (and "yea" with it, 2b) | |
| `g-ought-anything` | ought → anything | *aught*: "if ought but death part thee and me"; not "ye ought to" | approve; shifted, so R4 applies | |
| `g-left-stopped` | left → stopped | "left" before an -ing verb: "she left speaking unto her" | approve, but its own example "they left off to build" (GEN.11.8) needs "stopped building", not "stopped to build" | |
| `g-moved-stirred` | moved → stirred | a crowd or city stirred up (RUT.1.19); not "moved with compassion" | approve | |
| `g-seeing-since` | seeing → since | "seeing" giving a reason: "seeing the LORD hath testified against me" | approve | |
| `g-call-me-not-keep` | call me not → KEEP | a negative command with "not" after the object | approve (R5: it reads correctly) | |
| `g-convince-convict` | convince → convict | proving guilty (JUD.1.15) | approve; shifted, R4 | |
| `g-lust-desires` | lust, lusts → desires | desire of any kind; not where the text means sexual desire | approve with care: a meaning judgement on 43 verses, from the scorer's lone objection in Jude (the auditor did not share it). It has no KEEP sense, so add one for sexual desire if approved, or C6 warns on those verses | |
| `g-make-a-difference-between-make-a-distinction` | make a difference → make a distinction | distinguishing between people or things (JUD.1.22); not "having an effect" | approve | |
| `g-swelling-boastful` | swelling → boastful | "swelling words" (JUD.1.16) | reject (section 5) | |
| `g-saviour-keep` | Saviour → KEEP | the title of God or Christ | approve | |

"ought", "seeing", "moved" and "left" each also have a KEEP entry for the ordinary sense ("ye ought to", "seeing the multitudes", "moved with compassion", "was left"), made in the pre-pass and visible to agents. C6 counts them as senses of the same word, so approving the changed sense does not warn on ordinary uses. Only "lust" lacks one.

**Ruling (approve all as recommended, or list exceptions):**

## After the rulings

Claude then:

1. Ratifies or rejects the glossary entries named above with `glossary-review`, and adds the new ones with `applies_when`, all as ratified by Raymond. Any answer widened to the whole edition with `--edition` gets a real `applies_when` in place of "the sense ruled for <verse>", so translators elsewhere know when it applies.
2. Adds the 2a past forms to `data/archaic-forms.json`, updates the ten second-person entries that give old forms, and adds tests.
3. Brings `agents/translator-minimalist.md` in line with the unto ruling.
4. Moves "hell" to `locked`, if so ruled, and records the damnation verses.
5. Drafts the templates if you choose option A. They import only after you mark them reviewed.
6. Marks step 4 done in `AUDIT-FIXES.md` and logs the rulings in `viewer/DECISIONS.md`.
