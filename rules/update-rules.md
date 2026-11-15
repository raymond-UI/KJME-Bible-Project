# Update Rules

These rules apply to every agent that writes or judges text. Principle numbers (P1 to P9) refer to `SYSTEM.md`.

## Change categories

Every change carries exactly one category.

| Category | Use for | Example |
|---|---|---|
| `pronoun_sg` | thou, thee, thy, thine, thyself | thee → you (sg) |
| `pronoun_pl` | ye, you, your, yours, yourselves (plural in the KJV) | ye → you (pl) |
| `verb_form` | archaic verb endings and forms | hath → has, knowest → know |
| `archaic_word` | a word no longer in common use | thrice → three times |
| `shifted_meaning` | a word still in use whose meaning has changed | converted (turned around) → turned back |
| `syntax` | archaic word order or negation that blocks understanding | fail not → may not fail |
| `spelling` | an old spelling of the same word | shew → show |
| `punctuation` | only when another change forces it | |

## R1. Pronouns (P4)

The KJV marks number. Code tags every pronoun's number. Agents never re-judge it.

| KJV | Number | Update text | Mark |
|---|---|---|---|
| thou, thee | sg | you | sg |
| thy, thine (before a noun) | sg | your | sg |
| thine (standalone) | sg | yours | sg |
| thyself | sg | yourself | none needed |
| ye, you | pl | you | pl |
| your | pl | your | pl |
| yours | pl | yours | pl |
| yourselves | pl | yourselves | none needed |

### How number is shown

Number is stored as **data**, not baked into the text. Each candidate carries `pronoun_marks`: character spans with `sg` or `pl`.

How marks are displayed is a rendering choice, set by `config.plural_you_style`:

- **`marker`** (default): the text says "you". The renderer adds a plural marker, for example a superscript "pl". The text stays clean, and number is never lost.
- **`you_all`**: the text itself says "you all" for plural forms. Use this only when the output must be plain text. It is a visible edit, so log it as a `pronoun_pl` change.
- **`none`**: not allowed. It violates P4. Use it only to generate comparison views.

When a command drops its subject (R5: "remember ye the words" → "remember the words"), the mark moves to the verb, so the number is still there. Plain text in `you_all` style has no marks, so there the pronoun stays, put first ("you all remember").

## R2. Verb forms

Archaic person endings go to modern forms. Code applies table entries from `data/archaic-forms.json`. Agents handle forms the table does not cover.

- **Second person singular** (with thou): knowest → know, art → are, hast → have, wast → were, dost → do, didst → did, wilt → will, canst → can.
- **Third person singular:** hath → has, doth/doeth → does, saith → says, loveth → loves, cometh → comes.
- **`shall` stays `shall`.** It is still understood, and changing it alters register (P3).
- **Not verbs:** words ending in -est or -eth that are not verbs (greatest, beneath, Nazareth, Elizabeth). Code uses a stoplist. Agents double-check.

## R3. Archaic words

Replace a word only if a typical adult reader would not understand it correctly without a footnote.

- Use the closest modern equivalent with the same meaning.
- Prefer one word for one word.
- Keep the part of speech.
- Check the glossary first. If an entry exists for this sense, use it.
- A `KEEP` entry means keep the word.

## R4. Shifted meaning (P1)

A word whose modern meaning differs from its KJV meaning **must** change. Keeping it would change the meaning for a modern reader, which breaks P1 as surely as a wrong replacement.

- Entries are sense-conditioned. "Suffer" meaning *allow* changes. "Suffer" meaning *endure pain* stays.
- Decide the sense from the KJV context.
- If the sense cannot be settled from the English, mark the change `uncertain`. The batch escalates.
- If you keep the word but are unsure, list it in `doubts` (R11).

## R5. Syntax

Updating a word can break the grammar around it. The pronoun swap is the plain case: "call ye me" becomes "call you me", which is no English at all. Fix the grammar the update broke, and the grammar a modern reader misreads. Leave old grammar that still reads correctly.

**Always fix** (code tags the first two as `word_order` pretags, and C12 fails any left):

- **Inverted question.** A full verb before its subject becomes do-support. Keep the pronoun and the tense. "why call ye me Naomi" → "why do you call me Naomi". "Knowest thou" → "Do you know". An inverted auxiliary is already modern: "will ye go" → "will you go".
- **Command with its subject after the verb.** Drop the pronoun, or put it first when it is set off. "remember ye the words" → "remember the words". "return thou after" → "return after". "But, beloved, remember ye" may also become "But you, beloved, remember". A dropped pronoun keeps its number: code moves the mark to the verb (R1).
- **Old grammar with a modern meaning.** These read as something else today, so they follow their glossary senses: agentive "of" ("spoken of the apostles" → "by"), neuter "his" ("his leaf" → "its"), "should" for a future seen from the past (→ "would"), "which" for a person (→ "who"), indicative "be" ("These be they" → "These are they"), and "be" with a verb of motion as a perfect ("were come" → "had come", "is gone out" → "has gone out", "there are certain men crept in" → "certain men have crept in"; code tags these and C13 fails any left).

**Fix when the persona's threshold says so:**

- Verb-plus-not becomes do-support when the meaning is otherwise unclear or awkward. "I know not" → "I do not know". "having not" → "not having".
- Old idioms a reader can still parse ("took them wives", "how that").

**Never:**

- **Lose the mood.** "That thy faith fail not" is a subjunctive purpose clause. "May not fail" keeps it. "Will not fail" does not.
- Change a fixed phrase recorded in the glossary as `KEEP`. "Fear not" is the obvious one.
- Restructure a sentence to make it read more smoothly.

## R6. Supplied words (italics)

- Keep italic spans on words that remain.
- A replacement for an italic word inherits the italics.
- Remove a supplied word only when another change makes it redundant, and log the removal as a change.

## R7. Locked and escalate-only terms

See `data/locked-terms.json`.

- **`locked`:** never changed by an agent, in any category.
- **`escalate_only`:** an agent may propose a change, but it is always escalated. Examples: charity, Holy Ghost.
- Small-caps LORD and GOD keep their small-caps flag.

## R8. Punctuation and capitalization

- Keep KJV punctuation, including colon-heavy sentences.
- Keep KJV capitalization conventions. Do not capitalize pronouns referring to God; the KJV does not.

## R9. No additions

- No explanatory words.
- No footnotes in the text.
- No section headings.
- No harmonizing between parallel passages.

If a change's wording has more words than twice the KJV words it replaces, and more than 2 (C7 warns at `max(2, 2 × kjv_words)`), the change needs a reason that explains why fewer words could not carry the meaning.

## R10. Spelling

Modernize old spellings of the same word. Code applies them from the spelling table in `data/archaic-forms.json`, like the verb table: shew → show, stablish → establish, intreat → entreat, stedfastly → steadfastly. It also turns "an" into "a" before a sounded h ("an husband" → "a husband") but not a silent one ("an hour"). Two- and three-word spellings ("to night" → "tonight", "daughter in law" → "daughter-in-law") are glossary entries. A spelling is never kept for cadence. Proper names keep KJV spelling.

## R11. When in doubt

Keep the KJV wording, and list the word in the candidate's `doubts` with a question a person can answer.

The reviewers see the doubt. If the accepted text keeps the word, the question goes to a list a person answers once per word, and the batch is accepted.

## R12. Reference lookups

Agents have no network access. The only outside source is the offline `lookup` tool.

- Use it to settle what a KJV English word meant in 1611, for example whether "converted" means *turned around* or religious conversion.
- A lookup can support keeping or restoring the KJV sense. It never justifies moving away from it.
- Dataset glosses are evidence of sense, never wording to copy.
- Cite every lookup a change relied on in its `evidence`.
