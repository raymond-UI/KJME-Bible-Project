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
