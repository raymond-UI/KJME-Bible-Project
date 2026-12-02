# Viewer pass

Every screen besides the decision card ([decision-card-pass.md](decision-card-pass.md)). Seen in a headless Chromium at
1280×800 and 390×844 on Jude, before and after.

## Top bar
Job: say which book is open and switch it. Key element: the book name.

Copy  | 12 → 14/15 | hard fails: C3 | refine → pass
- "KJ" mark and "KJME": keep
- "Review" pill: cut (C3, it names the screen you are on)
- "Jude" with chevron: keep
- "Edited" view button, "More": keep

Layout | 15/18 | none | pass
- Squint test: the book name, then the view button.

## Rail header
Job: how much is left, and which tier is showing. Key element: "8 checks left".

Copy  | 10 → 14/15 | hard fails: C8 | refine → pass
- "8 checks left": keep
- "9 of 18 edits": cut. It counts in edits, the headline in checks, so the two numbers disagree at a glance. The bar
  keeps it, as its accessible label.
- Tier help "A modern reader would take the old word the wrong way. Check the new word keeps the 1611 sense.": shorten
  to "Check the new word keeps the 1611 sense." (the others likewise)
- "Show 2 checked" was set in caps like an eyebrow: same words, sentence case
- A finished tier showed nothing above that button: add "All checked here."

Layout | 11 → 15/18 | hard fails: L6 | redesign → pass
- Steps read "1 Meaning 6 · 2 Word swaps 2": two numbers on each, the step numeral carrying nothing the order does not
  (L6). Now "Meaning 6", with a ✓ when a tier is done.

## Check card
Job: approve or flag one edit. Key element: old → new.

Copy  | 12 → 14/15 | hard fails: none | refine → pass
- "Meaning shift" label, diff, reason, verse: keep
- "Your call" tag on edits of a passage the editor decided: replace with "Decided by <name>". It sat on edits the
  editor never looked at (1:4 "appointed", in the passage where the question was 1:6), so it said something untrue.
- "Looks right" / "Flag": keep. The A and F key hints now show on hover or keyboard focus only, and stay announced
  through aria-keyshortcuts.
- Evidence, Compare N translations, Why this passage reads this way: keep, one open at a time.
- Model-written reasons sometimes cite rule codes ("to keep P1"): fix in the translator prompts, not here.

Layout | 15/18 | none | pass
- Squint test: the green new word. One primary button.

## Footer and decisions list
Job: reach the decisions; send flags. Key element: open decisions.

Copy  | 11 → 14/15 | hard fails: C6 | refine → pass
- "Your 3 decisions" counted decided ones too: now "Decisions · 2 open", or "All decided"; hidden when a book has none
- "← Back to review" (C6 arrow glyph): now a chevron and "Checks"
- List header "Your 3 decisions" repeated the footer: now "2 open"

Layout | 14/18 | none | refine
- The decision rows are boxed cards like the check cards. Kept for now, since they are the same accordion.

## Text column
Job: read the passage with its edits. Key element: the verse text.

Copy  | 14/15 | none | pass
- "Jude", "18 edits in 25 verses", "Chapter 1": keep

Layout | 13 → 15/18 | none | refine → pass
- An open decision drew a tinted box around the paragraph and a second box behind each waiting verse inside it, so
  the passage read as a stack of boxes. Inside the open passage the per-verse tint is dropped.
- Opacity and progress transitions moved to ease-out, 250ms.

## View menu
Job: choose how the text is shown. Key element: the four views.

Copy  | 8 → 14/15 | hard fails: C1, C7 | rewrite → pass
- "TEXT" section label: cut (C1)
- "Edited / The updated text", "Track changes / Every change against the KJV", "Side by side / KJV and KJME in two
  columns": subtitles cut (C7)
- "Original / KJV 1769": kept, the edition is a fact
- Focus and Routine updates explanations: keep, they say what the toggle does

## More menu and run details
Copy  | 10 → 14/15 | hard fails: C7 | refine → pass
- "Glossary / Word rules and their status": subtitle cut (C7)
- "Run details / 25 verified": keep
- Unlabelled bars (clarity 4, pending human 2, human editor 1): add "Passages won"
- Verification sentence shortened to "All 25 verses rebuild to the KJV and to the accepted text."
- "Saved in this browser only. Copy them from the rail to send them on." → "Your checks and flags stay in this
  browser until you copy them."
- Credit line: keep

## Books menu
Copy  | 11 → 14/15 | hard fails: C1, C3 | refine → pass
- "READY TO REVIEW" eyebrow: cut (C1)
- "A book appears here once its run is exported to the viewer.": cut (C3)
- "25 verses · 18 edits · 8 checks left", "62 books not run yet": keep

Layout | 12 → 15/18 | hard fails: L4 | redesign → pass
- Each book was a bordered card; the current one a second brand border plus a ✓. Now plain rows, the current one
  tinted with its ✓.

## Glossary sheet
Copy  | 13/15 | none | pass
Layout | 14/18 | none | refine
- Every row carries a "provisional" pill and "0 uses". Both are real data, but when every row says the same thing they
  read as decoration (L6). Left for now; the glossary sheet needs its own pass once entries are ratified.

## Left as found, for later
1. Decision rows as plain list rows rather than cards.
2. Glossary status pill only where it differs from the run's default.
3. "Passages won" labels are harness keys ("pending human"); name them in the export.
