import { expect, test } from "bun:test";
import type { Card } from "../src/types";
import type { CardView, SpotView } from "./logic";
import { bar, bookIn, check, esc, hardPage, hardReady, home, pageFor, practiceResult, progressPage, shell, signedOut, nextPath, practiceOver, practising, staleCheck, teamPage, type Hard, type Helper, type Me } from "./views";

const verse = "Thus says the LORD; in the cities of the vale.";
const spot = (kjv: string, opts: string[]): SpotView => {
  const at = verse.indexOf(kjv), parts = (w: string): [string, string, string] => [verse.slice(0, at), w, verse.slice(at + kjv.length)];
  return { key: `JER.33.13|${kjv}`, ref: "33:13", kjv, parts: parts(kjv), options: [{ wording: null, label: kjv, parts: parts(kjv) }, ...opts.map((o) => ({ wording: o, label: o, parts: parts(o) }))] };
};
const vale = spot("vale", ["Valley"]);
const view: CardView = { title: "Jeremiah 33", question: "Which reads best?", context: "Old word <b>", spots: [vale] };
const card = (extra: Partial<Card> = {}): Card => ({ id: "P:JER.33.b02", book: "JER", run: "main-JER", kind: "passage", seq: 1, spots: [{ key: vale.key, judge: "Valley" }], view, ...extra });
const me = (extra: Partial<Me> = {}): Me => ({ name: "Grace", owner: false, today: 3, total: 40, practice: { done: 10, total: 10 }, ...extra });

test("text from people and cards is escaped", () => {
  expect(esc(`<script>"x"&'y'`)).toBe("&#60;script&#62;&#34;x&#34;&#38;&#39;y&#39;");
  expect(bar(me({ name: "<script>" }), "home", 0)).not.toContain("<script>");
  const h: Helper = { email: "a@b.c", name: "<img onerror=x>", added_at: "", can_share: 1, total: 0, today: 0, practice: { done: 0, total: 10 }, agreement: { same: 0, of: 0 } };
  expect(teamPage([h], false)).not.toContain("<img");
  expect(check({ card: card(), practice: { done: 0, total: 0 }, picks: [undefined], reason: "</textarea><script>" }, 0, false)).not.toContain("<script>");
});

test("only the owner sees Team, Progress and Hard cards, with the hard count", () => {
  expect(bar(me(), "home", 2)).not.toContain("#/team");
  const owner = bar(me({ owner: true }), "hard", 2);
  expect(owner).toContain("Hard cards 2");
  expect(owner).toMatch(/href="#\/hard" class="on"/);
});

test("a check waits for loading, says when all is done, and sends only once every spot is answered", () => {
  expect(check(undefined, 0, false)).toContain("Loading");
  expect(check(null, 0, false)).toContain("All done");
  const c = { card: card(), practice: { done: 0, total: 0 }, picks: [undefined], reason: "" };
  expect(check(c, 5, false)).toMatch(/data-act="send" data-live="send" disabled/);
  expect(check(c, 5, false)).toContain("5 answered today");
  const ready = check({ ...c, picks: [{ w: "Valley" }] }, 5, false);
  expect(ready).not.toMatch(/data-act="send"[^>]*disabled/);
  expect(ready).toContain(`<span class="was">vale</span> <span class="now">Valley</span>`);
  // While a send is in flight neither answer button works.
  expect(check({ ...c, picks: [{ w: "Valley" }] }, 5, true)).toMatch(/data-act="all-unsure" disabled/);
  // Writing their own opens a field with what they typed.
  expect(check({ ...c, picks: [{ own: "low ground" }] }, 5, false)).toContain(`value="low ground"`);
});

test("a check in a book names it, says when the book is done, and is stale once the address names another book", () => {
  const c = { card: card(), practice: { done: 0, total: 0 }, picks: [undefined], reason: "" };
  expect(check(c, 2, false)).toContain("Jeremiah · 2 answered today");
  expect(check(null, 0, false, "JER")).toContain("Jeremiah is done for now");
  expect(check(null, 0, false, "JER")).toContain("Pick another book");
  expect(staleCheck(undefined, "JER")).toBe(true);
  expect(staleCheck(c, "JER")).toBe(false);
  expect(staleCheck(c, undefined)).toBe(false);
  expect(staleCheck(c, "GEN")).toBe(true);
  expect(staleCheck({ ...c, card: card({ practice: true }) }, "GEN")).toBe(false);
  expect(staleCheck({ ...c, result: { ruled: [] } }, "JER")).toBe(true);
  // After the last practice card, Next goes home to pick a book.
  expect(practiceOver("#/check", { done: 10, total: 10 })).toBe(true);
  expect(practiceOver("#/check", { done: 9, total: 10 })).toBe(false);
  expect(practiceOver("#/check/JER", { done: 10, total: 10 })).toBe(false);
  expect(practiceOver("#/check", undefined)).toBe(false);
  expect([practising({ done: 2, total: 5 }), practising({ done: 5, total: 5 }), practising(undefined)]).toEqual([true, false, false]);
  expect([nextPath("#/check/jer"), nextPath("#/check")]).toEqual(["/api/next?book=JER", "/api/next"]);
});

test("a practice check shows its place in practice, then how Raymond ruled", () => {
  const c = { card: card({ practice: true }), practice: { done: 2, total: 10 }, picks: [{ w: "Valley" } as const], reason: "" };
  expect(check(c, 0, false)).toContain("Practice 3 of 10");
  const shown = check({ ...c, result: { ruled: [{ key: vale.key, ruled: "valley" }], note: "Plain <i>" } }, 0, false);
  expect(shown).toContain("How Raymond ruled");
  expect(shown).toContain("Plain &#60;i&#62;");
  // Not graded: no verdict on whether the helper matched.
  const differed = practiceResult(view, { ruled: [{ key: vale.key, ruled: null }] }, [{ w: "Valley" }]);
  expect(differed).toContain("Raymond: keep");
  expect(differed).not.toMatch(/Differed|Same|matched/);
});

test("home welcomes a first visit, keeps helpers in practice, then lists every book", () => {
  const first = home(me({ total: 0, practice: { done: 0, total: 10 } }), undefined);
  expect(first).toContain("Welcome, Grace");
  expect(first).toContain("Start practice");
  expect(first).toContain("show how this works");
  const practising = home(me({ total: 0, practice: { done: 4, total: 10 } }), { books: { JER: { open: 3 } }, order: ["JER"] });
  expect(practising).toContain("Go on with practice");
  expect(practising).not.toContain("#/check/JER");
  const progress = { books: { GEN: { open: 2 }, JER: { decided: 1, open: 3 }, RUT: { applied: 3 }, MAT: { open: 5 } }, active: { GEN: 2, JER: 1 }, order: ["GEN", "RUT", "JER", "MAT"] };
  const later = home(me(), progress);
  expect(later).toContain("Thank you, Grace");
  expect(later).not.toContain("Practice");
  // Nowhere to carry on, so the first book nobody is in: Matthew.
  expect(later).toContain(`<a class="btn wide" href="#/check/MAT">Start with Matthew</a>`);
  expect(later).toContain("Old Testament");
  expect(later).toContain("New Testament");
  expect(later).toContain("2 people this week");
  expect(later).toContain("1 person this week");
  expect(later).toMatch(/href="#\/check\/RUT"><b>Ruth<\/b><span class="n">Done/);
  expect(later).toContain("1 of 4");
  expect(later).toContain("All books: 4 of 14 checks done.");
  expect(home(me({ book: "JER" }), progress)).toContain("Carry on with Jeremiah<small>3 left</small>");
  expect(home(me(), { books: { RUT: { applied: 3 } }, order: ["RUT"] })).toContain("Every check is done");
  // All of Jeremiah's open checks are answered by this person and wait for a second one: don't send them back there.
  const waiting = home(me({ book: "JER" }), { ...progress, left: { GEN: 2, MAT: 5 } });
  expect(waiting).not.toContain("Carry on");
  expect(waiting).toContain("Start with Matthew");
  expect(waiting).toMatch(/<b>Jeremiah<\/b><span class="n">1 of 4<\/span><span class="small people">Waiting for someone else/);
  expect(home(me({ book: "JER" }), { ...progress, left: { JER: 1 } })).toContain("Carry on with Jeremiah<small>1 left</small>");
  expect(home(me(), { ...progress, left: {} })).toContain("Nothing is waiting for you right now");
  expect(home(me(), undefined)).toContain("Loading");
});

test("the team page lists helpers with practice, counts and agreement", () => {
  expect(teamPage(undefined, false)).toContain("Loading");
  expect(teamPage([], true)).toContain("No helpers yet");
  expect(teamPage([], true)).toContain(`type="submit" disabled`);
  const h: Helper = { email: "g@x.org", name: "Grace", added_at: "", can_share: 1, total: 1200, today: 4, practice: { done: 3, total: 10 }, agreement: { same: 9, of: 10 } };
  const page = teamPage([h, { ...h, name: "Tom", practice: { done: 10, total: 10 }, agreement: { same: 0, of: 0 } }], false);
  expect(page).toContain("3 of 10");
  expect(page).toContain(">Done<");
  expect(page).not.toContain('data-act="clear"');
  expect(page).toContain("90%");
  expect(page).toContain("none yet");
  expect(page).toContain("1,200");
});

test("progress totals every book", () => {
  expect(progressPage(undefined)).toContain("Loading");
  expect(progressPage({ books: {}, order: [] })).toContain("No checks uploaded yet");
  const page = progressPage({ books: { JER: { applied: 2, open: 1, hard: 1 } }, order: ["JER"] });
  expect(page).toContain("2<small>of 4</small>");
  expect(page).toContain("<td>Jeremiah</td>");
});

test("a hard card shows who said what, and rules only once every spot has a wording", () => {
  const h: Hard = { card: card(), answers: [
    { spot: vale.key, name: "Tom", value: { w: "lowland" }, reason: "Plain <b>" },
    { spot: vale.key, name: "Ada", value: { unsure: true }, reason: "Unsure why" },
  ] };
  expect(hardPage(undefined, undefined, {}, false)).toContain("Loading");
  expect(hardPage([], undefined, {}, false)).toContain("No hard cards");
  const page = hardPage([h], undefined, {}, false);
  expect(page).toContain("Plain &#60;b&#62;");
  expect(page).toContain("Not sure: Ada");
  expect(page).toContain("<b>Judge</b>");
  expect(page).toMatch(/data-act="rule"[^>]*disabled/);
  expect(hardPage([h], h.card.id, { [vale.key]: { w: "lowland" } }, false)).not.toMatch(/data-act="rule"[^>]*disabled/);
  expect(hardPage([h], h.card.id, { [vale.key]: { own: "dale" } }, false)).toContain(`value="dale"`);
  // A card the Mac couldn't save is ruled in the viewer, so it has no Rule button here.
  const unsaved = hardPage([{ ...h, unsaved: true }], undefined, {}, false);
  expect(unsaved).toContain("couldn't fit the wording");
  expect(unsaved).not.toContain(`data-act="rule"`);
});

test("a hard card is ready only with a wording for every spot", () => {
  expect(hardReady([vale], {})).toBe(false);
  expect(hardReady([vale], { [vale.key]: { unsure: true } })).toBe(false);
  expect(hardReady([vale], { [vale.key]: { own: " " } })).toBe(false);
  expect(hardReady([vale], { [vale.key]: { w: null } })).toBe(true);
});

test("the page follows the address, and helpers can't open the owner's pages", () => {
  expect(pageFor("#/check", false)).toBe("check");
  expect(pageFor("#team", true)).toBe("team");
  expect(pageFor("#/team", false)).toBe("home");
  expect(pageFor("#/nope", true)).toBe("home");
  expect(pageFor("", false)).toBe("home");
  expect(pageFor("#/check/JER", false)).toBe("check");
  expect(bookIn("#/check/1sa")).toBe("1SA");
  expect(bookIn("#/check")).toBeUndefined();
  expect(bookIn("#/check/JER/x")).toBeUndefined();
});

test("the shell wraps a page with its bar, error and toast, all escaped", () => {
  const out = shell(me(), "check", { hardCount: 0, error: "<b>bad</b>", toast: "Saved <i>" }, "<p>body</p>");
  expect(out).toContain(`class="body with-footer"`);
  expect(out).toContain(`<p class="error">&#60;b&#62;bad&#60;/b&#62;</p><p>body</p>`);
  expect(out).toContain(`<div class="toast">Saved &#60;i&#62;</div>`);
  expect(shell(me(), "home", { hardCount: 0 }, "")).not.toContain("error");
  expect(signedOut("No <access>")).toContain("No &#60;access&#62;");
  expect(signedOut(undefined)).toContain(`<p class="sub"></p>`);
});

test("people who asked to join show above the team, with a safe profile link", () => {
  const a = { email: "grace@example.com", name: "Grace <b>", profile: "https://www.linkedin.com/in/grace\"x", asked_at: "2026-12-02T10:00:00Z" };
  const html = teamPage([], false, [a]);
  expect(html).toContain("Asked to join");
  expect(html).toContain(">linkedin.com<");
  expect(html).toContain('data-act="accept"');
  expect(html).not.toContain("<b>");
  expect(html).not.toContain('grace"x');
  expect(teamPage([], false, [])).not.toContain("Asked to join");
});

test("a check just sent can be shared, above the next one or once the book is done", () => {
  const c = { card: card(), practice: { done: 0, total: 0 }, picks: [undefined], reason: "" };
  expect(check(c, 0, false)).not.toContain(`data-act="share"`);
  for (const html of [check(c, 0, false, undefined, "Ruth 1:4"), check(null, 0, false, "RUT", "Ruth 1:4")]) {
    expect(html).toContain("Saved Ruth 1:4");
    expect(html).toContain(`data-act="share"`);
  }
});

test("each helper has a switch for sharing, which asks for the other setting", () => {
  const h: Helper = { email: "g@x.org", name: "Grace", added_at: "", can_share: 1, total: 0, today: 0, practice: { done: 5, total: 5 }, agreement: { same: 0, of: 0 } };
  expect(teamPage([h], false)).toMatch(/role="switch" aria-checked="true" aria-label="Grace can share"[^>]*data-on=""/);
  expect(teamPage([{ ...h, can_share: 0 }], false)).toMatch(/aria-checked="false"[^>]*data-on="1"/);
});
