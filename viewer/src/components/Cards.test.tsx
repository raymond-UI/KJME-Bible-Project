import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Batch, ViewerData } from "../types";
import { buildModel } from "../model";
import { questionKey } from "../answers";
import type { Status } from "./Doc";
import { DecisionCard, GroupCard, type CardApi } from "./Cards";
import { HowDecided, PlainRuns, Snippet } from "./bits";
import php from "../fixtures/PHP.pilot-php-001.json";
import { openJude } from "../test-data";
import { Prose, RulesContext } from "./Rules";

const data = php as unknown as ViewerData;
const model = buildModel(data);
const noop = () => {};
const api = (o: Partial<CardApi> = {}): CardApi => ({
  data, model, active: null, status: () => null, note: () => "", answers: {}, live: true, saving: null, saveErrors: {}, savedOnly: {}, focusNote: 0,
  open: noop, approve: noop, flag: noop, undo: noop, setNote: noop, pickAnswer: noop, pickAll: noop, save: async () => true, rule: async () => true, drift: async () => true, copy: noop, jump: noop, gloss: noop, ...o,
});
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const card = (key: string, o: Partial<CardApi> = {}) => html(<GroupCard gr={model.groupBy.get(key)!} api={api({ active: key, ...o })} />);

const routine = model.groupBy.get("routine")!;
const single = model.groups.find((g) => g.items.length === 1 && g.key !== "routine" && (g.items[0]!.c.evidence?.length ?? 0) > 0)!;
const many = model.groups.find((g) => g.items.length > 1 && g.key !== "routine")!;

describe("GroupCard", () => {
  test("closed, it shows the swap, a dot and where it is", () => {
    const h = html(<GroupCard gr={single} api={api()} />);
    expect(h).toContain("<s>" + single.c.kjv);
    expect(h).toContain(`dot c-${single.color}`);
    expect(h).toContain(`${single.items[0]!.v.ch}:${single.items[0]!.v.v}`);
    expect(h).not.toContain('class="cb"');
    expect(html(<GroupCard gr={many} api={api()} />)).toContain(`×${many.items.length}`);
    expect(html(<GroupCard gr={routine} api={api()} />)).toContain("<b>Routine forms</b>");
  });

  test("open, a single edit shows its context, reason and extras", () => {
    const h = card(single.key);
    expect(h).toContain('class="cb"');
    expect(h).toContain('class="ctx"');
    expect(h).toContain("Looks right");
    expect(h).toContain("<summary>Evidence</summary>");
    expect(h).toMatch(/Compare \d+ translations/);
  });

  test("open, a repeated edit lists every place and approves them together", () => {
    const h = card(many.key);
    expect(h.match(/class="place"/g)?.length).toBe(many.items.length);
    expect(h).toContain(`Approve all ${many.items.length}`);
    expect(h).toContain(`${many.items.length} places`);
  });

  test("routine forms list each pair once", () => {
    const h = card("routine");
    expect(h).toContain("follow a fixed table");
    const pairs = new Set(routine.items.map((x) => x.c.kjv.toLowerCase() + "→" + x.c.update));
    expect(h.match(/<span><s>/g)?.length).toBe(pairs.size);
  });

  test("approved and flagged states", () => {
    const ok = card(many.key, { status: (): Status => "ok" });
    expect(ok).toContain(`Approved in all ${many.items.length} places`);
    expect(ok).toContain('class="chk"');
    expect(card(single.key, { status: (): Status => "ok" })).toContain("✓ Approved<");
    const fl = card(single.key, { status: (): Status => "flag", note: () => "too loose" });
    expect(fl).toContain("Flagged");
    expect(fl).toContain('id="note"');
    expect(fl).toContain("too loose");
    expect(html(<GroupCard gr={single} api={api({ status: () => "flag" })} />)).toContain('class="flg"');
  });

  test("a glossary edit links to its entry", () => {
    const g = model.groups.find((x) => x.gloss)!;
    expect(card(g.key)).toContain(`Glossary · ${g.gloss!.status}`);
  });
});

describe("DecisionCard", () => {
  const jdata = openJude(), jmodel = buildModel(jdata);
  const japi = (o: Partial<CardApi> = {}) => api({ data: jdata, model: jmodel, ...o });
  const x = jmodel.decs.find((y) => y.d.questions.some((q) => q.kjv === "first estate"))!, d = x.d;
  const many = jmodel.decs.find((y) => y.d.questions.length > 1)!;

  test("closed, it names the disputed words and where they are", () => {
    const h = html(<DecisionCard x={x} api={japi()} />);
    expect(h).toContain("<b>“first estate”</b>");
    expect(h).toContain(d.focus);
    expect(h).not.toContain('class="cb"');
    expect(html(<DecisionCard x={many} api={japi()} />)).toContain("“railing”, “error”, “charity”");
  });

  test("open, it asks about the words alone: keep them, each wording once, or other wording", () => {
    const h = html(<DecisionCard x={x} api={japi({ active: x.key })} />);
    expect(h).toContain("Keep “first estate”");
    expect(h).toContain(">first position<");
    expect(h).toContain(">first state<");
    expect(h).toContain("Recommended");
    expect(h).toContain('placeholder="Other wording"');
    expect(h.match(/type="radio"/g)?.length).toBe(d.questions[0]!.choices.length + 1);
    expect(h).toContain("<mark>first estate</mark>");
    expect(h).toContain(`${d.settled.length} settled edits`);
    expect(h).toContain(">Save decision</button>");
    expect(h).not.toMatch(/Choose [A-Z]|option [A-Z]/);
  });

  test("a pick shows in the verse, with its objections; typed wording too", () => {
    const qi = 0, q = many.d.questions.find((y) => y.choices.some((c) => c.objections.length))!, i = q.choices.findIndex((c) => c.objections.length);
    const answers = { [many.d.batch]: { [questionKey(q)]: { wording: q.choices[i]!.wording } } };
    const h = html(<DecisionCard x={many} api={japi({ active: many.key, answers })} />);
    expect(h).toContain(`<mark>${q.choices[i]!.wording}</mark>`);
    expect(h).toContain("objects:");
    const typed = html(<DecisionCard x={x} api={japi({ active: x.key, answers: { [d.batch]: { [questionKey(d.questions[qi]!)]: { other: "original rank" } } } })} />);
    expect(typed).toContain("<mark>original rank</mark>");
  });

  test("Save waits for a pick on every question; the recommendation is shown but not checked (A1-16b)", () => {
    const none = html(<DecisionCard x={x} api={japi({ active: x.key })} />);
    expect(none).toMatch(/<button class="act sv" disabled="">Save decision/);
    expect(none).not.toContain('checked=""');
    const q = d.questions[0]!, i = q.choices.findIndex((c) => c.recommended);
    const picked = html(<DecisionCard x={x} api={japi({ active: x.key, answers: { [d.batch]: { [questionKey(q)]: { wording: q.choices[i]!.wording } } } })} />);
    expect(picked).toMatch(/<button class="act sv">Save decision/);
    expect(picked).toContain('checked=""');
  });

  test("empty typed wording cannot be saved; the static viewer copies instead; errors show", () => {
    const h = html(<DecisionCard x={x} api={japi({ active: x.key, answers: { [d.batch]: { [questionKey(d.questions[0]!)]: { other: " " } } } })} />);
    expect(h).toMatch(/<button class="act sv" disabled="">Save decision/);
    expect(html(<DecisionCard x={x} api={japi({ active: x.key, live: false })} />)).toContain(">Copy decision</button>");
    expect(html(<DecisionCard x={x} api={japi({ active: x.key, saving: d.batch })} />)).toContain("Saving…");
    expect(html(<DecisionCard x={x} api={japi({ active: x.key, saveErrors: { [d.batch]: "run hold first" } })} />)).toContain("run hold first");
  });

  test("a passage saved to the run whose export failed says so, without offering Save again (A1-16c)", () => {
    const h = html(<DecisionCard x={x} api={japi({ active: x.key, savedOnly: { [d.batch]: "Saved to the run, but the viewer file did not update" } })} />);
    expect(h).toContain("Saved to the run");
    expect(h).not.toContain("Save decision");
  });

  test("an open passage with no words to pick says it is open and how to answer it (A1-16d)", () => {
    const bare = { ...x, d: { ...d, questions: [], status: "escalated" } };
    const h = html(<DecisionCard x={bare} api={japi({ active: x.key })} />);
    expect(h).not.toContain("Decided");
    expect(h).toContain(`resolve --run ${jdata.run.id} --batch ${d.batch}`);
  });

  test("a decided passage reads back, without choices", () => {
    const old = model.decs[0]!;
    const h = html(<DecisionCard x={old} api={api({ active: old.key })} />);
    expect(h).toContain(`Decided by ${old.d.resolved_by}`);
    expect(h).not.toContain('type="radio"');
    const q = d.questions[0]!, done = { ...d, status: "resolved", resolved_by: "Raymond Asogwa", questions: [{ ...q, chosen: q.choices.findIndex((c) => c.wording === "first state") }] };
    const h2 = html(<DecisionCard x={{ ...x, d: done }} api={japi({ active: x.key })} />);
    expect(h2).toContain("<mark>first state</mark>");
    expect(h2).toContain("Decided by Raymond Asogwa");
    expect(h2).not.toContain("Save decision");
  });
});

describe("bits", () => {
  test("PlainRuns marks insertions and deletions and drops markers", () => {
    const h = html(<PlainRuns runs={[{ t: "a " }, { t: "old", c: "del" }, { t: "new", c: "ins" }, { t: "x", m: "pl" }]} />);
    expect(h).toBe("a <del>old</del><ins>new</ins>");
  });

  test("Snippet highlights one change", () => {
    const v = model.items[0]!.v, cid = model.items[0]!.c.id;
    expect(html(<Snippet v={v} cid={cid} />)).toContain('class="hl"');
  });

  test("HowDecided says who chose the wording", () => {
    const b = (d: object) => ({ decision: d }) as unknown as Batch;
    expect(html(<>{HowDecided({ b: undefined })}</>)).toBe("");
    expect(html(<>{HowDecided({ b: b({ decided_by: "human" }) })}</>)).toContain("Decided by you");
    expect(html(<>{HowDecided({ b: b({ decided_by: "Raymond Asogwa" }) })}</>)).toContain("Decided by Raymond Asogwa");
    expect(html(<>{HowDecided({ b: b({ outcome: "select", winner_author: "translator-cadence", confidence: 0.8 }) })}</>)).toBe("<span>From the Cadence translation · 80% sure</span>");
    expect(html(<>{HowDecided({ b: b({ outcome: "merge" }) })}</>)).toBe("<span>Combined from several translations</span>");
  });
});

test("rule codes in model text become buttons that explain the rule", () => {
  const rules = { R4: { title: "Shifted meaning", text: "A word whose meaning changed must change." } };
  const h = html(<RulesContext.Provider value={rules}><Prose text="Under R4, and R9 too" /></RulesContext.Provider>);
  expect(h).toContain('<button type="button" class="rule">R4</button>');
  expect(h).toContain("R9 too");
  expect(html(<Prose text="Under R4" />)).toBe("Under R4");
});
