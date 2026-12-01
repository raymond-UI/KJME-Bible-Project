import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Manifest, ViewerData } from "./types";
import { buildModel } from "./model";
import { App } from "./App";
import { Viewer } from "./Viewer";
import php from "./fixtures/PHP.pilot-php-001.json";
import index from "./fixtures/index.json";
import { openJude } from "./test-data";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const data = php as unknown as ViewerData;
const manifest = index as Manifest;
const model = buildModel(data);
const RUN = data.run.id;

let root: Root, host: HTMLElement, copied: string[];

beforeEach(() => {
  localStorage.clear();
  location.hash = "";
  document.body.innerHTML = '<div id="root"></div>';
  host = document.getElementById("root")!;
  root = createRoot(host);
  copied = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { copied.push(t); } } });
});
afterEach(() => act(() => root.unmount()));

const mount = async () => { await act(async () => root.render(<Viewer data={data} manifest={manifest} code="PHP" switchBook={() => {}} live={false} reload={async () => {}} />)); };
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const key = (k: string) => act(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); });
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });
const saved = () => JSON.parse(localStorage.getItem("kjme:review:" + RUN) ?? "{}") as Record<string, { s: string; note: string }>;
const open = () => $("[data-card].on")?.getAttribute("data-card") ?? null;
const ruleGroups = model.ordered.filter((g) => g.tier === "rule");
const firstPending = model.ordered.find((g) => g.tier !== "rule")!;

describe("Viewer", () => {
  test("by-rule checks start out approved, once per run", async () => {
    await mount();
    for (const g of ruleGroups) expect(saved()[g.key]?.s).toBe("ok");
    expect(localStorage.getItem("kjme:ruleSeeded:" + RUN)).toBe("true");
    const ruleEdits = ruleGroups.reduce((n, g) => n + g.items.length, 0);
    expect($("#prog .pbar")!.getAttribute("aria-label")).toBe(`${ruleEdits} of ${model.items.length} edits checked`);
  });

  test("an un-approved rule check stays un-approved", async () => {
    localStorage.setItem("kjme:ruleSeeded:" + RUN, "true");
    await mount();
    expect(saved()).toEqual({});
  });

  test("opens on the first check left, in the meaning tier", async () => {
    await mount();
    expect(open()).toBe(firstPending.key);
    expect($(".step[aria-pressed=true]")!.textContent).toContain("Meaning");
  });

  test("A approves the open check and moves to the next", async () => {
    await mount();
    await key("a");
    expect(saved()[firstPending.key]?.s).toBe("ok");
    const next = model.ordered.find((g) => g.key !== firstPending.key && !saved()[g.key])!;
    expect(open()).toBe(next.key);
  });

  test("F flags with a note, and Copy sends the flags", async () => {
    await mount();
    await key("f");
    expect(saved()[firstPending.key]?.s).toBe("flag");
    const note = $<HTMLTextAreaElement>("#note")!;
    await act(() => { note.value = "too loose"; note.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(saved()[firstPending.key]?.note).toBe("too loose");
    expect($("#cpmsg")!.textContent).toBe("Copy 1 flag");
    await act(async () => { $("#cpmsg")!.click(); });
    expect(copied[0]).toContain(`KJME review of run ${RUN}`);
    expect(copied[0]).toContain(`${firstPending.c.kjv} → ${firstPending.c.update}`);
    expect(copied[0]).toContain(": too loose");
    expect($("#cpmsg")!.textContent).toBe("Copied");
    note.focus();
    await key("f");
    expect(saved()[firstPending.key]?.s).toBe("flag");
    await act(() => { note.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.activeElement).not.toBe(note);
    await key("f");
    expect(saved()[firstPending.key]).toBeUndefined();
  });

  test("Undo clears an approval", async () => {
    await mount();
    await click($(`[data-card="${CSS.escape(firstPending.key)}"] .act.ok`));
    await click($(".grpbtn"));
    await click($(`[data-card="${CSS.escape(firstPending.key)}"] .card-h`));
    expect($(".done-l")).not.toBeNull();
    await click($(`[data-card="${CSS.escape(firstPending.key)}"] .lnk`));
    expect(saved()[firstPending.key]).toBeUndefined();
  });

  test("J and K move between checks; a card header toggles it", async () => {
    await mount();
    const cards = () => $$("#list [data-card]").map((c) => c.dataset.card!);
    await key("j");
    expect(open()).toBe(cards()[1]!);
    await key("k");
    expect(open()).toBe(cards()[0]!);
    await key("ArrowDown");
    expect(open()).toBe(cards()[1]!);
    await click($("[data-card].on .card-h"));
    expect(open()).toBeNull();
  });

  test("keys are ignored while typing or with a modifier", async () => {
    await mount();
    await act(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", metaKey: true, bubbles: true })); });
    expect(saved()[firstPending.key]).toBeUndefined();
  });

  test("] collapses the rail, and the mini button brings it back", async () => {
    await mount();
    await key("]");
    expect($(".shell")!.className).toContain("railc");
    await click($("#mini"));
    expect($(".shell")!.className).not.toContain("railc");
    await click($("#railbtn"));
    expect($(".shell")!.className).toContain("railc");
  });

  test("picking an underline in the text opens its check", async () => {
    await mount();
    const g = model.ordered.filter((x) => x.tier !== "rule")[1]!;
    await click($(`#doc [data-g="${CSS.escape(g.key)}"]`));
    expect(open()).toBe(g.key);
  });

  test("tiers switch the list, and a finished tier shows its checked cards on request", async () => {
    await mount();
    await click($$(".step").find((b) => b.textContent!.includes("By rule"))!);
    expect($(".step[aria-pressed=true]")!.textContent).toContain("By rule");
    const btn = $(".grpbtn")!;
    expect(btn.textContent).toBe(`Show ${ruleGroups.length} checked`);
    await click(btn);
    expect($$("#list [data-card]").length).toBe(ruleGroups.length);
  });

  test("approving everything finishes the review", async () => {
    await mount();
    for (let i = 0; i < model.groups.length && open(); i++) await key("a");
    expect($(".fin")!.textContent).toContain("Every edit has a check.");
    expect($("#prog .pn")!.textContent).toBe("All checked");
  });

  test("decisions: decided passages read back, and the list goes back to review", async () => {
    await mount();
    await click($$("#foot .lnk")[0]!);
    expect($$("#list [data-card]").length).toBe(model.decs.length);
    const x = model.decs[0]!;
    await click($(`[data-card="${CSS.escape(x.key)}"] .card-h`));
    expect($(`[data-card="${CSS.escape(x.key)}"]`)!.textContent).toContain(`Decided by ${x.d.resolved_by}`);
    await click($("#prog .lnk"));
    expect(open()).toBe(firstPending.key);
  });

  test("a decision mark in the text opens that decision", async () => {
    await mount();
    await click($(".callmark"));
    expect($("#prog .pt")!.textContent).toMatch(/open$|All decided/);
  });

  test("menus open, switch the view, and close on Escape or a click outside", async () => {
    await mount();
    await click($("#viewbtn"));
    expect($(".pop")).not.toBeNull();
    await act(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect($(".pop")).toBeNull();
    await click($("#viewbtn"));
    await act(() => { $("#doc")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    expect($(".pop")).toBeNull();
    await click($("#viewbtn"));
    await click($$(".pop button").find((b) => b.textContent!.includes("Side by side"))!);
    expect($("#doc")!.className).toContain("splitv");
    expect(localStorage.getItem("kjme:view2")).toBe('"split"');
    for (const id of ["#morebtn", "#bookbtn"]) { await click($(id)); expect($(".pop")).not.toBeNull(); await click($(id)); }
  });

  test("the book picker lists the canon, filters as you type and opens the first match on Enter", async () => {
    const picked: string[] = [];
    await act(async () => root.render(<Viewer data={data} manifest={manifest} code="PHP" switchBook={(c) => picked.push(c)} live={false} reload={async () => {}} />));
    await click($("#bookbtn"));
    expect($$(".bcell")).toHaveLength(66);
    expect($(".bcell.cur")!.textContent).toContain("Philippians");
    const q = $<HTMLInputElement>(".bq")!;
    expect(document.activeElement).toBe(q);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(q, "phil");
      q.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect($$(".bcell").map((b) => b.textContent)).toEqual(["Philippians", "Philemon"]);
    await act(async () => { q.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(picked).toEqual(["PHP"]);
  });

  test("the glossary opens from a card and closes from its scrim", async () => {
    await mount();
    const g = model.ordered.find((x) => x.gloss && x.tier !== "rule");
    if (!g) return;
    await click($(`[data-card="${CSS.escape(g.key)}"] .card-h`));
    await click($(`[data-card="${CSS.escape(g.key)}"] .meta .tag`));
    expect($("#gloss")).not.toBeNull();
    await click($("#scrim"));
    expect($("#gloss")).toBeNull();
  });

  test("a verse link jumps to the verse", async () => {
    location.hash = "#v-PHP-2-6";
    await mount();
    expect($("#v-PHP-2-6")!.className).toContain("flash");
  });
});

describe("App", () => {
  const books = { PHP: data };
  beforeEach(() => { window.__KJME_INLINE__ = { manifest, books }; });
  afterEach(() => { delete window.__KJME_INLINE__; });

  test("loads the book in the address and shows it", async () => {
    location.hash = "#php";
    await act(async () => root.render(<App />));
    await act(async () => {});
    expect($("#bookname")!.textContent).toBe("Philippians");
    expect($$("#doc .v").length).toBe(data.verses.length);
  });

  test("says so when nothing has been exported", async () => {
    window.__KJME_INLINE__ = { manifest: { books: [] } as unknown as Manifest, books: {} };
    await act(async () => root.render(<App />));
    expect(host.textContent).toContain("No books have been exported yet.");
  });
});

describe("answering a passage", () => {
  const jdata = openJude(), jmodel = buildModel(jdata);
  const x = jmodel.decs.find((y) => y.d.questions.some((q) => q.kjv === "first estate"))!;
  const card = () => $(`[data-card="${CSS.escape(x.key)}"]`)!;
  const radio = (label: string) => [...card().querySelectorAll("label.row")].find((l) => l.textContent!.startsWith(label))!.querySelector("input")!;
  const mountJud = async (live: boolean, reload = async () => {}) => {
    await act(async () => root.render(<Viewer data={jdata} manifest={manifest} code="JUD" switchBook={() => {}} live={live} reload={reload} />));
    await click($$("#foot .lnk")[0]!);
    await click(card().querySelector(".card-h"));
  };

  test("a pick is kept in the browser and shows in the verse; Save sends the answers and reloads", async () => {
    const sent: unknown[] = [];
    let reloaded = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{"ok":true}'); }) as unknown as typeof fetch;
    try {
      await mountJud(true, async () => { reloaded++; });
      await click(radio("first state"));
      expect(card().querySelector(".qv mark")!.textContent).toBe("first state");
      expect(JSON.parse(localStorage.getItem("kjme:answers:" + jdata.run.id)!)).toEqual({ [x.d.batch]: { "JUD.1.6|first estate": { wording: "first state" } } });
      expect($("#cpmsg")!.hidden).toBe(false);
      await act(async () => { card().querySelector<HTMLButtonElement>(".act.sv")!.click(); });
      expect(sent).toEqual([{ run: jdata.run.id, batch: x.d.batch, answers: [{ verse_id: "JUD.1.6", kjv: "first estate", wording: "first state", category: "shifted_meaning" }] }]);
      expect(reloaded).toBe(1);
      expect(localStorage.getItem("kjme:answers:" + jdata.run.id)).toBe("{}");
    } finally { globalThis.fetch = realFetch; }
  });

  test("other wording is typed in; the static viewer copies the answer", async () => {
    await mountJud(false);
    const field = card().querySelector<HTMLInputElement>(".otherw")!;
    await act(async () => { field.focus(); });
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setValue.call(field, "original rank"); field.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(card().querySelector(".qv mark")!.textContent).toBe("original rank");
    await act(async () => { card().querySelector<HTMLButtonElement>(".act.sv")!.click(); });
    expect(copied[0]).toBe(`- ${x.d.passage}: 1:6 "first estate" → "original rank"`);
  });
});

describe("the whole glossary", () => {
  const prop = (id: string, form: string, vid: string) => ({
    id, kjv_form: form, existing: [],
    entries: [{ id: "e-" + id, sense: "a sense", update: form + "x", examples: [{ id: vid, ref: vid, kjv: null }] }],
  });
  const jdata = { ...openJude(), proposals: [prop("g-a", "estate", "JUD.1.6"), prop("g-b", "ought", "2CH.13.5"), prop("g-c", "oughtest", "1KI.1.1")] };
  const mountJud = async () => {
    await act(async () => root.render(<Viewer data={jdata} manifest={manifest} code="JUD" switchBook={() => {}} live={false} reload={async () => {}} />));
    await click($$("#foot .lnk")[0]!);
  };
  const forms = () => $$("#list [data-card^='g|']").map((c) => c.getAttribute("data-card"));

  test("a book lists its own proposals; the whole glossary lists all, found by word", async () => {
    await mountJud();
    expect(forms()).toEqual(["g|g-a"]);
    await click($$(".scope button").find((b) => b.textContent!.startsWith("Whole glossary"))!);
    expect(forms().sort()).toEqual(["g|g-a", "g|g-b", "g|g-c"]);
    const q = $<HTMLInputElement>(".gq")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setValue.call(q, "ough"); q.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(forms().sort()).toEqual(["g|g-b", "g|g-c"]);
    expect(localStorage.getItem("kjme:callscope")).toContain("glossary");
  });
});
