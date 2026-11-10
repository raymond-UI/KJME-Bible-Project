import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ViewerData } from "../types";
import { buildModel, type View } from "../model";
import { Doc, verseDomId, type Status } from "./Doc";
import php from "../fixtures/PHP.pilot-php-001.json";

const data = php as unknown as ViewerData;
const model = buildModel(data);
const [g0, g1, g2] = model.groups;

const render = (view: View, o: { mech?: boolean; active?: string | null; status?: (k: string) => Status } = {}) =>
  renderToStaticMarkup(
    <Doc data={data} model={model} view={view} mech={o.mech ?? false} focus active={o.active ?? null} status={o.status ?? (() => null)} onPick={() => {}} />,
  );
const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0;

describe("Doc", () => {
  test("every verse is drawn once, with an anchor", () => {
    const html = render("clean");
    expect(count(html, /class="v[ "]/g)).toBe(data.verses.length);
    expect(html).toContain(`id="${verseDomId("PHP.2.6")}"`);
  });

  test("one heading per chapter", () => {
    expect(count(render("clean"), /<h2 class="ch"/g)).toBe(new Set(data.verses.map((v) => v.ch)).size);
  });

  test("every reviewable edit is underlined in the edited text", () => {
    const html = render("clean");
    for (const it of model.items) expect(html).toContain(`data-key="${it.key}"`);
  });

  test("track changes marks removals and insertions", () => {
    const html = render("track");
    expect(html).toMatch(/<del class="u /);
    expect(html).toMatch(/<ins class="u /);
  });

  test("a deleted run whose first change is routine still opens its check, struck through (track)", () => {
    const v = data.verses.find((x) => x.runs.inline.some((r) => r.c?.includes("del") && r.k && model.itemBy.has(x.id + "|" + r.k)))!;
    const runs = v.runs.inline.map((r) => (r.c?.includes("del") && r.k ? { ...r, k: "m-routine," + r.k } : r));
    const d2 = { ...data, verses: [{ ...v, runs: { ...v.runs, inline: runs } }] } as ViewerData;
    const html = renderToStaticMarkup(<Doc data={d2} model={model} view="track" mech={false} focus active={null} status={() => null} onPick={() => {}} />);
    const del = runs.find((r) => r.k?.startsWith("m-routine,"))!;
    expect(html).toContain(`data-key="${model.itemBy.get(v.id + "|" + del.k!.split(",")[1])!.key}"`);
    expect(count(html, /<del class="u /g)).toBe(runs.filter((r) => r.c?.includes("del") && r.k).length);
  });

  test("a deleted run with no card is still struck through (track)", () => {
    const v = data.verses.find((x) => x.runs.inline.some((r) => r.c?.includes("del") && r.k))!;
    const runs = v.runs.inline.map((r) => (r.c?.includes("del") && r.k ? { ...r, k: "m-routine" } : r));
    const d2 = { ...data, verses: data.verses.map((x) => (x === v ? { ...x, runs: { ...x.runs, inline: runs } } : x)) } as ViewerData;
    const html = renderToStaticMarkup(<Doc data={d2} model={model} view="track" mech={false} focus active={null} status={() => null} onPick={() => {}} />);
    expect(html).toContain(`<del>${runs.find((r) => r.k === "m-routine")!.t}</del>`);
  });

  test("side by side puts KJV and KJME in rows", () => {
    const html = render("split");
    expect(html).toContain("KJV 1769");
    expect(count(html, /class="v srow/g)).toBe(data.verses.length);
  });

  test("the original view shows the KJV wording", () => {
    expect(render("kjv")).toContain(' k"');
  });

  test("routine updates show only when asked for", () => {
    for (const view of ["clean", "track", "kjv"] as const) {
      expect(render(view)).not.toContain('class="m"');
      expect(render(view, { mech: true })).toContain('class="m"');
    }
  });

  test("the open check is lit, and the text dims around it", () => {
    const html = render("clean", { active: g0!.key });
    expect(html).toContain(" on\"");
    expect(html).toContain("hasA");
    expect(html).toContain("focusing");
    expect(render("clean")).not.toContain("focusing");
  });

  test("an open decision lights its passage", () => {
    const d = model.decs[0]!;
    expect(render("split", { active: d.key })).toMatch(new RegExp(`class="para split on hasA" data-batch="${d.d.batch}"`));
    expect(count(render("clean"), /class="callmark"/g)).toBe(model.decs.length);
  });

  test("checked and flagged edits are styled", () => {
    const html = render("clean", { status: (k) => (k === g1!.key ? "ok" : k === g2!.key ? "flag" : null) });
    expect(html).toContain(" done");
    expect(html).toContain(" flagged");
  });

  test("italics inside a change or a routine update stay italic (A1-16e)", () => {
    const d = structuredClone(data), v = d.verses.find((x) => x.runs.read.some((r) => r.c?.startsWith("chg ")) && x.runs.read.some((r) => r.c === "mech"))!;
    const chg = v.runs.read.find((r) => r.c?.startsWith("chg "))!, mech = v.runs.read.find((r) => r.c === "mech")!;
    chg.c = "it " + chg.c;
    mech.c = "it mech";
    const html = (mechOn: boolean) => renderToStaticMarkup(
      <Doc data={d} model={buildModel(d)} view="clean" mech={mechOn} focus active={null} status={() => null} onPick={() => {}} />);
    expect(html(false)).toMatch(new RegExp(`<span class="u [^"]*"[^>]*><i>${chg.t}</i></span>`));
    expect(html(false)).toContain(`<i>${mech.t}</i>`);
    expect(html(true)).toContain(`<span class="m"><i>${mech.t}</i></span>`);
  });
});
