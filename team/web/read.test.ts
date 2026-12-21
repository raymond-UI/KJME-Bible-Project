import { expect, test } from "bun:test";
import { answerBody, closeIn, findRef, keyAction, openAt, openPicker, sameChapter, saved, saveOf, pickerScroll, scrollFor, startPlace, toggleBookIn, leftIn, nextOpen, pickOf, placeIn, readHash, readPage, readSwitch, valueOf, verseRuns, wordShown, booksLike, type ReadSpot, type Reading } from "./read";
import { bar, pageFor } from "./views";

const spot = (v: number, kjv: string, before: string, after: string, extra: Partial<ReadSpot> = {}): ReadSpot => ({
  card: `W:${kjv}`, kind: "word", question: `Is “${kjv}” clear?`, v,
  spot: { key: `MAT.6.${v}|${kjv}`, ref: `Matthew 6:${v}`, kjv, parts: [before, kjv, after], options: [{ wording: null, label: kjv, parts: [before, kjv, after] }, { wording: "on earth", label: "on earth", parts: [before, "on earth", after] }] },
  ...extra,
});
const ten = spot(10, "in earth", "Your will be done ", ", as it is in heaven."), two = spot(2, "glory of men", "that they may have ", ".");
const reading = (extra: Partial<Reading> = {}): Reading => ({
  place: { book: "MAT", ch: 6 }, reason: "",
  books: { MAT: { chapters: 28, open: { 5: 3, 6: 2 } }, MRK: { chapters: 16, open: {} } },
  chapter: { book: "MAT", ch: 6, verses: [[1, "Take heed."], [2, "that they may have glory of men."], [10, "Your will be done in earth, as it is in heaven."]], spots: [two, ten] },
  ...extra,
});

test("a read address names a book, chapter and maybe a verse", () => {
  expect(placeIn("#/read/mat/6")).toEqual({ book: "MAT", ch: 6 });
  expect(placeIn("#/read/MAT/6/10")).toEqual({ book: "MAT", ch: 6, v: 10 });
  expect(placeIn("#/read")).toBeNull();
  expect(readHash({ book: "ISA", ch: 53, v: 5 })).toBe("#/read/ISA/53/5");
  expect(pageFor("#/read/MAT/6", false)).toBe("read");
  expect(pageFor("#/read", false)).toBe("read");
});

test("a typed reference finds its place, the way people say them", () => {
  expect(findRef("John 3:16", undefined)).toEqual({ book: "JHN", ch: 3, v: 16 });
  expect(findRef("isa 53", undefined)).toEqual({ book: "ISA", ch: 53 });
  expect(findRef("1 cor 13 4", undefined)).toEqual({ book: "1CO", ch: 13, v: 4 });
  expect(findRef("mt 6.10", undefined)).toEqual({ book: "MAT", ch: 6, v: 10 });
  expect(findRef("Song of Solomon 2", undefined)).toEqual({ book: "SNG", ch: 2 });
  expect(findRef("Nahum 1", undefined)?.book).toBe("NAM");
  expect(findRef("Mark 40", reading().books)).toEqual({ book: "MRK", ch: 16 });
  expect(findRef("John", undefined)).toBeNull();
  expect(findRef("zzz 3", undefined)).toBeNull();
  expect(booksLike("john")).toEqual(["JHN", "1JN", "2JN", "3JN"]);
});

test("open words sit where their check says, or where the words now are, and never overlap", () => {
  const text = "Your will be done in earth, as it is in heaven.";
  expect(verseRuns(text, [ten], [0])).toEqual([{ text: "Your will be done " }, { text: "in earth", spot: 0 }, { text: ", as it is in heaven." }]);
  const moved = spot(10, "in earth", "Thy will be done ", ", as it is in heaven.");
  expect(verseRuns(text, [moved], [0])[1]).toEqual({ text: "in earth", spot: 0 });
  const gone = spot(10, "in the earth", "x", "y"), inside = spot(10, "earth", "Your will be done in ", ",");
  expect(verseRuns(text, [gone], [0])).toEqual([{ text }]);
  expect(verseRuns(text, [ten, inside], [0, 1]).filter((r) => r.spot !== undefined)).toEqual([{ text: "in earth", spot: 0 }]);
});

test("an answered word reads as the person's wording, and opens with their pick", () => {
  const own = { ...ten, mine: { value: { w: "upon the earth" } } };
  expect(wordShown(ten)).toBe("in earth");
  expect(wordShown(own)).toBe("upon the earth");
  expect(wordShown({ ...ten, mine: { value: { unsure: true } } })).toBe("in earth");
  expect(pickOf(own)).toEqual({ own: "upon the earth" });
  expect(pickOf({ ...ten, mine: { value: { w: "on earth" } } })).toEqual({ w: "on earth" });
  expect(pickOf({ ...ten, mine: { value: { w: null } } })).toEqual({ w: null });
  expect(valueOf({ own: "  " })).toBeNull();
  expect(valueOf({ own: " upon it " })).toEqual({ w: "upon it" });
  expect(valueOf({ unsure: true })).toEqual({ unsure: true });
});

test("the next word to answer is the first unanswered one below, else from the top", () => {
  const spots = [two, ten, spot(14, "trespasses", "", "")];
  expect(nextOpen(spots, undefined)).toBe(0);
  expect(nextOpen(spots, 1)).toBe(2);
  expect(nextOpen(spots, 2)).toBe(0);
  expect(nextOpen([{ ...two, mine: { value: { w: null } } }, ten], undefined)).toBe(1);
  expect(nextOpen([{ ...two, mine: { value: { w: null } } }], 0)).toBeUndefined();
});

test("words left count the chapter on screen as answered, other chapters from the book counts", () => {
  const r = reading({ chapter: { ...reading().chapter!, spots: [{ ...two, mine: { value: { w: null } } }, ten] } });
  expect(leftIn(r, "MAT", 6)).toBe(1);
  expect(leftIn(r, "MAT", 5)).toBe(3);
  expect(leftIn(r, "MRK", 1)).toBe(0);
});

test("the chapter shows each verse on its line, open words marked, and the next one to answer", () => {
  const html = readPage(reading());
  expect(html.match(/class="v[ "]/g)?.length).toBe(3);
  expect(html).toContain(`<span class="v has" id="v10"><span class="vn">10</span>Your will be done <button class="rspot" data-read="1">in earth</button>`);
  expect(html).toContain("<b>2</b> marked words to answer");
  expect(html).toContain(`Next to answer <span>6:2</span>`);
  expect(html).toContain(`href="#/read/MAT/5"`);
  expect(html).toContain(`href="#/read/MAT/7"`);
  expect(html).not.toContain("class=\"sheet\"");
});

test("the end of a book leads on to the next book with text", () => {
  const html = readPage(reading({ place: { book: "MAT", ch: 28 }, chapter: { book: "MAT", ch: 28, verses: [[1, "In the end."]], spots: [] } }));
  expect(html).toContain(`href="#/read/MRK/1"`);
  expect(html).toContain("Nothing to answer in this chapter.");
});

test("a word's sheet asks its question, offers the wordings with KJV marked, and saves once something is picked", () => {
  const open = readPage(reading({ at: 1 }));
  expect(open).toContain(`<span class="ref">Matthew 6:10</span>`);
  expect(open).toContain("Is “in earth” clear?");
  expect(open).toContain(`<span class="tag">KJV</span>`);
  expect(open).toContain("Write my own wording");
  expect(open).toMatch(/data-act="read-save"[^>]*disabled/);
  expect(open).toContain(`class="rspot cur"`);
  expect(open).not.toContain("Next to answer");
  const own = readPage(reading({ at: 1, pick: { own: "upon earth" } }));
  expect(own).toContain(`value="upon earth"`);
  expect(own).not.toMatch(/data-act="read-save"[^>]*disabled/);
});

test("the picker lists books in Bible order with what's left, and the open book's chapters", () => {
  const html = readPage(reading({ find: { q: "", book: "MAT" } }));
  expect(html.indexOf("Old Testament")).toBeLessThan(html.indexOf("New Testament"));
  expect(html).toContain(`Matthew<small>5 to answer</small>`);
  expect(html).toContain(`Mark<small class="none">Nothing to answer</small>`);
  expect(html).toContain(`Genesis<small>Not on the site yet</small>`);
  expect(html).toContain(`href="#/read/MAT/6" data-act="close-find" class="on has"`);
  expect(html).toContain(`href="#/read/MAT/7" data-act="close-find" class=""`);
  const typed = readPage(reading({ find: { q: "mark 4:3" } }));
  expect(typed).toContain(`Go to Mark 4:3`);
  expect(typed).not.toContain("Old Testament");
});

test("the header carries the book and chapter switcher on the read page, for helpers too", () => {
  const me = { name: "Grace", owner: false, today: 0, total: 0, practice: { done: 5, total: 5 } };
  const html = bar(me, "read", 0, readSwitch(reading()));
  expect(html).toContain(`href="#/read" class="on">Read`);
  expect(html).toContain(`Matthew 6<svg`);
  expect(html).toContain(`aria-label="Go to a verse"`);
  expect(bar(me, "home", 0)).not.toContain("where");
});

test("reading starts where the person left off, else at the first chapter with words to answer", () => {
  const books = { MAT: { chapters: 28, open: { 5: 0, 6: 2 } }, RUT: { chapters: 4, open: { 2: 1 } } };
  expect(startPlace(books, { book: "MAT", ch: 9 })).toEqual({ book: "MAT", ch: 9 });
  expect(startPlace(books, { book: "ZEC", ch: 1 })).toEqual({ book: "RUT", ch: 2 });
  expect(startPlace(books, null)).toEqual({ book: "RUT", ch: 2 });
  expect(startPlace({ RUT: { chapters: 4, open: {} } }, null)).toEqual({ book: "GEN", ch: 1 });
  expect(sameChapter(reading().chapter, { book: "MAT", ch: 6, v: 3 })).toBe(true);
  expect(sameChapter(undefined, { book: "MAT", ch: 6 })).toBe(false);
});

test("a word's sheet opens with the earlier answer, and closes with the picker", () => {
  const answered = spot(10, "in earth", "Your will be done ", ", as it is in heaven.", { mine: { value: { w: "on earth" }, reason: "plainer" } });
  const r = reading({ find: { q: "" } });
  r.chapter!.spots = [answered];
  expect(openAt(r, 3)).toBe(false);
  expect(openAt(r, 0)).toBe(true);
  expect([r.at, r.pick, r.reason, r.find]).toEqual([0, { w: "on earth" }, "plainer", undefined]);
  expect(closeIn(r)).toBe(true);
  expect(closeIn(r)).toBe(false);
  openPicker(r);
  expect(r.find).toEqual({ q: "", book: "MAT" });
  expect(toggleBookIn(r, "MAT")).toBe(true);
  expect(r.find?.book).toBeUndefined();
  toggleBookIn(r, "RUT");
  expect(r.find?.book).toBe("RUT");
  expect(closeIn(r)).toBe(true);
  expect(toggleBookIn(r, "RUT")).toBe(false);
});

test("a tapped word scrolls into sight above the sheet, or beside it on a wide screen", () => {
  expect(scrollFor(300, 844, false, 400)).toBe(0);
  expect(scrollFor(700, 844, false, 400)).toBeCloseTo(700 - (52 + (444 - 52) * 0.45));
  expect(scrollFor(20, 844, false, 400)).toBeLessThan(0);
  expect(scrollFor(700, 900, true)).toBe(0);
  expect(scrollFor(880, 900, true)).toBeCloseTo(880 - 315);
  expect(pickerScroll(500, { scrollTop: 0, clientHeight: 600 }, true)).toBe(436);
  expect(pickerScroll(500, { scrollTop: 0, clientHeight: 600 }, false)).toBe(436);
  expect(pickerScroll(200, { scrollTop: 50, clientHeight: 600 }, false)).toBe(50);
});

test("keys: Escape closes, Enter in the search box jumps", () => {
  expect(keyAction("Escape", "")).toBe("close");
  expect(keyAction("Enter", "read-q")).toBe("jump");
  expect(keyAction("Enter", "read-reason")).toBeNull();
});

test("saving one word sends just that word, marks it, and counts it off", () => {
  const a = spot(2, "glory of men", "that they may have ", "."), b = spot(10, "in earth", "Your will be done ", ", as it is in heaven.");
  const r = reading();
  r.chapter!.spots = [a, b];
  expect(saveOf(r)).toBeNull();
  openAt(r, 1);
  expect(saveOf(r)).toBeNull();
  r.pick = { w: "on earth" }; r.reason = "  plainer ";
  const x = saveOf(r)!;
  expect(answerBody(x)).toEqual({ card: "W:in earth", answers: [{ key: "MAT.6.10|in earth", value: { w: "on earth" }, reason: "plainer" }] });
  expect(saved(r, x)).toBe("Saved. 1 left in Matthew 6.");
  expect([b.mine, r.at, r.books!.MAT!.open[6]]).toEqual([{ value: { w: "on earth" }, reason: "plainer" }, undefined, 1]);
  openAt(r, 0); r.pick = { unsure: true };
  expect(saved(r, saveOf(r)!)).toBe("Saved. That's every marked word in Matthew 6.");
  openAt(r, 0); r.pick = { w: null };
  saved(r, saveOf(r)!);
  expect(r.books!.MAT!.open[6]).toBe(0);
});
