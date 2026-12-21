# Review team

A private site where Raymond and invited helpers review the judge's cards. Helpers are regular believers who know the scriptures well, not scholars. Their answers become rulings on their own, without waiting for Raymond.

## Who can get in

- Cloudflare Access in front of everything, with a one-time code sent by email. No passwords, nothing to install.
- Access lets any email ask for a code; the Worker checks the signed Access token itself and lets in only emails on the helpers list. So adding or removing a helper is one step on the Helpers page, with no Access settings to change.
- Raymond adds a helper with first name and email, then sends them the link himself (no email service to set up). Removing someone stops them at once; their answers stay.
- Every answer carries the helper's first name.
- Helpers only ever get one card at a time from the database, never the book files, so STEPBible data is not reposted.

## What helpers answer

- **Helpers get:** passage read-throughs and word-swap cards, each asking *Does the new wording read naturally, and does it say the same thing?*
- **Raymond keeps:** glossary proposals and drift groups (2,364 open).
- Open for helpers today: 2,078 cards (about 610 passages and 1,468 words), plus 37 practice cards from Raymond's rulings.
- Not sent to helpers: passages held for something other than wording, and 172 passages whose held text no longer contains the KJV words (219 spots). No answer to those can be saved, in the viewer either, so they stay with Raymond until the harness is fixed.
- The helper screen is phone-first: one card at a time. Each disputed span shows in its verse, with its choices under it: **keep** the King James words, a listed wording, **Write my own wording**, or **Not sure**. The verse updates as they pick, the old words struck through and the new ones in green. An optional **Why?** goes with the answer.
- In a passage, every span is its own answer, so one wrong word doesn't hold back the rest. Changes already settled for the whole Bible are listed under the verses, not asked about.
- Helpers answer blind: the judge's answer stays hidden, so agreement means something. Cards carry the passage's plain-language context, or the translator's question without its bookkeeping. The 1611 meaning, the Hebrew or Greek and other verses are still to add.
- Word cards offer **Keep** plus any wording the translator's question names (about half do), and **Suggest a word**. A judge pass could write a plain question and candidate wordings for the rest; not run yet, since it costs subscription time.
- New helpers start with 5 practice cards, mixed across books, that Raymond has already ruled on one at a time (not bulk saves). They see his ruling and reason after each. Nothing is graded and nobody is locked out. Practice ends once a helper answers a real check. Raymond has no practice.
- After sending a check, a helper can share it as a picture for Instagram, WhatsApp and the like: each disputed wording as a question for friends. Helpers answer blind, so a picture of their own pick is only offered once the check is finished. Raymond turns sharing on or off for each helper on the Team page; it starts on. Readers of kjmebible.com can share any finished change. The pictures are drawn on the person's own device (`site/web/share/`), and nothing is uploaded.
- Every book is open. Home lists the books with checks done and how many people worked in each this week; anyone can tap a book. The main button carries on in the last book checked, or starts in the first book nobody is working in, so helpers spread out. Picking a book frees the cards held in others. `BOOK_ORDER` can still limit the site to some books.

## Reading a chapter

- **Read** in the header opens any book with text on the site, including books not published yet. Each verse sits on its own line. The book and chapter switcher stays in the header, so changing place never needs a scroll to the top: tap it for the books in Bible order (each with how many words are left to answer, and its chapters), or tap the search button and type a reference such as "John 3:16" or "1 cor 13".
- Words still open are marked in amber where they sit in the text. Tapping one opens a sheet with the same question and choices as a check (a side panel on a wide screen), with the surrounding verses still in view. Saving answers that one word: it turns green and counts toward the decision like any other answer.
- Anyone past practice can answer any marked word, even one on a check someone else is holding. Words the rule has already decided, or sent to Raymond, read as plain text. A word answered here also counts as answered on its check, so that check isn't handed to the same person again.
- The text comes from the Mac: the sync uploads each book's draft text (`/api/sync/text`, table `chapters`) when it changes, and once a day anyway.

## How a card gets decided (no waiting on Raymond)

Each spot (one disputed span in one verse) is decided on its own. The judge's answer is one vote, each helper's is one, and **Not sure** is none.

1. One helper answers. If they match the judge, the spot is decided.
2. If they differ, a second helper answers. Two matching votes that nothing else equals win. A wording a helper typed needs a second helper to give it too.
3. If it is still split, or someone said **Not sure**, a third helper answers. Still no winner: the card goes to Raymond's **Hard cards** list, without holding up anything else.
4. A card is decided when all its spots are. Where the judge gave no answer, two helpers must agree.
5. About 1 decided card in 5 (fixed by its id) goes to a second helper anyway. This measures how well helpers agree with each other; it never changes the decision.
6. A card handed to a helper stays theirs for a day, then goes back to the pool.

Raymond can overrule any decided card later. Every ruling records whose answers decided it.

## Turning decisions into rulings

- The cloud stores answers and decisions. Rulings are still made by the harness on the Mac, through the same code Save uses now.
- A background job on the Mac (`harness/scripts/team-sync.ts`, launchd template in `team/launchd/`) runs every 10 minutes. It pulls newly decided cards, saves them through `resolve` and `answer-question` (`by`: "team: Grace, Tom"), re-exports the books they touch, marks the cards applied, then uploads every book's open cards. Cards Raymond has since ruled in the viewer close on the site.
- A decided card whose wording no longer fits the text goes to Raymond's Hard cards instead of retrying.
- The job and the viewer's Save both write to the runs. They rarely touch the same run at the same moment, but there is no lock between them yet.
- No one has to be at the Mac, but it has to be awake. While it sleeps, decisions wait in the cloud and apply when it wakes. Moving the harness to a small server later would remove this dependency.

## Pieces

| Piece | Where |
|---|---|
| Helper screen and API | One Worker, `team/` (static files plus `/api/*`) |
| Cards, answers, helpers | D1 (`team/migrations/`) |
| Sign-in | Cloudflare Access, email one-time code; a service token for the Mac |
| Rulings | Mac harness, background job (launchd) |

Account: "Mzed studio - personal". Raymond's email and the Access settings are Worker secrets, never in the repo.

## Order of work

1. ~~Split the shared glossary proposals out of each book file (about 86% of each file).~~ Done.
2. ~~Worker and D1: helpers, card assignment, answers, the decision rule.~~ Built and tested locally (`team/`, `bun test`); not deployed yet.
3. ~~Mac job: pull decided cards, save rulings, re-export, upload.~~ Built; tested end to end against a local site and a throwaway copy of the Jeremiah run. Not installed.
4. ~~Helper screen, practice cards, and Raymond's pages: Team (add, remove, practice score, agreement), Progress per book, and Hard cards with every answer and reason and a form to rule.~~ Built (`team/web/`, bundled into `team/public/app.js`); tested against a local site.
5. ~~Go live.~~ Deployed to "Mzed studio - personal" behind Access, every book open, sync job installed on the Mac.

## Going live

Done: the D1 database `kjme-team` (schema applied) and the Worker `kjme-team` on review.kjmebible.com (the workers.dev address is off).

Left, in this order:

1. **Turn on Zero Trust** for "Mzed studio - personal" (free plan) and pick a team name.
2. **Access application** for review.kjmebible.com: login method "One-time PIN"; one policy, Allow, include "Everyone" (anyone may ask for a code; the Worker lets in only Raymond and helpers). Session length 1 month. Copy its Application Audience (AUD) tag.
3. **Service token** for the Mac (Access > Service credentials). Add a second policy to the same application, action **Service Auth**, including that token.
4. **Worker secrets**, from `team/`: `npx wrangler secret put OWNER_EMAIL`, then `ACCESS_TEAM` (the team name), `ACCESS_AUD` and `MACHINE_CLIENT_ID` (the token's client id).
5. **Mac**: in `harness/.env` set `KJME_TEAM_URL=https://review.kjmebible.com`, `KJME_TEAM_CLIENT_ID` and `KJME_TEAM_CLIENT_SECRET`. Run `bun scripts/team-sync.ts --books JER` once from `harness/`, then install the launchd job (steps in `team/launchd/org.kjme.team-sync.plist`).
6. **Pilot**: sign in, do the practice cards yourself, add two helpers on the Team page, and send them the address.

A card the team decided but the Mac couldn't fit into the text shows on Hard cards with a note: rule it in the viewer, and it closes on the next sync.
