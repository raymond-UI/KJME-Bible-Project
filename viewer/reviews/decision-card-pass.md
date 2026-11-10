# Decision card pass

The card for an escalated passage, before and after the rebuild. Checked on Jude (b02, b03, b05) in the dev
server; the screenshot tool timed out, so the after state was checked from the rendered text and the DOM, not by eye.

## Decision card (before)
Job: answer the passage's open question. Key element: the disputed words in the verse.

Copy  | 6/15 | hard fails: C2, C8 | rewrite
- Header showed the passage's long question ("Should JUD.1.6 'first estate' become..."): cut, the words alone say it
- Option labels "first state (auditor's alternative; matches the 1611 sense)": shorten to the wording
- "Pick one" style instruction lines: cut (C8)
- Context paragraph: keep

Layout | 7/18 | hard fails: L4, L6 | redesign
- Squint test: three equal boxed option cards with letter badges A, B, C. Each card showed the whole five-verse
  passage, so the reader could not see which words were in question ("first estate" or "unto"?).

Feedback
- [Redesign] "I'm I resolving "first estate" or "unto" or what?" → Focal point 0, L4
- [Redesign] "why can't I answer on the viewer?" → candidate rule: a decision card must end in its own action

Directions
1. One question per disputed span: the verse once, the span marked, choices as plain radio rows.
2. One primary path: Save from the card; Copy only where the viewer cannot save.

## Decision card (after)
Job: same. Key element: the verse line with the disputed span marked.

Copy  | 13/15 | hard fails: none | pass
- Header: the quoted words and the verse ref, e.g. “railing”, “error”, “charity” 1:9–12: keep
- Choice rows: "Keep “x”" or the wording, plus who backs it in small text: keep
- "Recommended": keep, it is the run's real recommendation
- "Other wording" placeholder: keep, it is the only label the field has
- Objections show only under the picked row: keep
- "N settled edits" disclosure: keep, closed by default
- "Save decision" / "Copy decision" / "Saving…": keep
- Context paragraph: keep, but its model-written last sentence often narrates the options ("The options are: keep
  the KJV words, or change them...") (C3). That comes from the auditor's prompt, not the viewer; fix it there.

Layout | 15/18 | hard fails: none | pass
- Squint test: the marked words in the verse read first, then the radio rows under it.
- No boxed option cards, no letter badges, no numbering. Spacing groups each question.
- Motion: the mark's background changes in 150ms ease-out when the pick changes; nothing else moves; off under
  prefers-reduced-motion.

Directions
1. Change the escalation prompt so `context` explains the 1611 and modern senses only, without listing the options.
