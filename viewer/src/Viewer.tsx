// One book under review: the text on the left, the rail of checks on the right (a bottom sheet on narrow screens).
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { DriftAnswer, GlossaryRuling, Manifest, ViewerData } from "./types";
import type { Answer, Answers } from "./answers";
import { RulesContext } from "./components/Rules";
import { buildModel, type Group, type Model, type Tier, type View } from "./model";
import { firstOpen, keyAction, messageText, nextOpen, tally, type KeyAction, type Review } from "./review";
import {
  flashVerse, narrow, scrollCard, scrollDoc, typing, useCopy, useDecisions, useKeydown, useNarrow, useOutsideClose, useReview,
  useScroll, useStable, useStored,
} from "./hooks";
import { Doc, verseDomId } from "./components/Doc";
import { DecisionCard, GroupCard, type CardApi } from "./components/Cards";
import { WordCard } from "./components/Words";
import { BlindContext, PileHead } from "./components/Judge";
import { CalibHead, CalibStart } from "./components/Calibration";
import { callLabel, cardKey, drawSample, normAnswers, normDrift, normRulings, type Calib, type Norm } from "./calibrate";
import { isDrift, isProp, isWord, piled, type Call } from "./judged";
import { ProposalCard } from "./components/Proposals";
import { DriftCard } from "./components/Drift";
import { CollapseButton, CopyFallback, Foot, MiniRail, Progress, SheetHandle, Steps, TierList, type Mode } from "./components/Rail";
import { BooksPop, GlossarySheet, MoreMenu, RunPop, TopBar, ViewMenu, type GlossFilter, type Overlay } from "./components/Chrome";

type From = "doc" | "mark" | "card" | "next";

/** Which check is open, which tier and list are showing, and moving between them. */
function useNav(model: Model, review: Review, setRail: (c: boolean) => void) {
  const { ordered, groups, groupBy } = model;
  const list = useRef<HTMLDivElement>(null);
  const [active, setActiveKey] = useState<string | null>(() => firstOpen(ordered, review)?.key ?? null);
  const [tier, setTier] = useState<Tier>(() => firstOpen(ordered, review)?.tier ?? "meaning");
  const [mode, setMode] = useState<Mode>("review");
  const [showDone, setShowDone] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const scroll = useScroll(active, list);

  /** Open a check or decision, switching the rail to the list it is in. */
  const show = (key: string | null) => {
    setActiveKey(key);
    if (key?.startsWith("d|") || key?.startsWith("w|") || key?.startsWith("g|") || key?.startsWith("f|")) setMode("calls");
    else if (key) { setMode("review"); setTier(groupBy.get(key)!.tier); }
  };
  const setActive = (key: string | null, from: From) => {
    if (from === "card" && active === key) return setActiveKey(null);
    show(key);
    if (key && from !== "next") setRail(false);
    if (narrow()) setSheetOpen(true);
    scroll(true, from !== "doc");
  };
  const advance = (fromKey: string, r: Review) => {
    const next = nextOpen(ordered, fromKey, r);
    setShowDone(false);
    if (next) setActive(next.key, "next");
    else { setActiveKey(null); scroll(false, false, true); }
  };
  const move = (dir: number) => {
    if (mode !== "review") return;
    const vis = [...document.querySelectorAll<HTMLElement>("#list [data-card]")].map((c) => c.dataset.card!);
    const i = active ? vis.indexOf(active) : -1, n = vis[i < 0 ? 0 : i + dir];
    if (n) setActive(n, "next");
  };
  const pickTier = (t: Tier) => {
    setTier(t); setShowDone(false);
    setActiveKey(groups.find((g) => g.tier === t && !review[g.key])?.key ?? null);
    scroll(false, true);
  };
  const pickMode = (m: Mode) => { setMode(m); show(m === "review" ? firstOpen(ordered, review)?.key ?? null : null); };
  return { active, tier, mode, showDone, setShowDone, sheetOpen, setSheetOpen, setActive, advance, move, pickTier, pickMode, list };
}

interface KeyCtx { open: Group | undefined; isOk: boolean; approve: (k: string) => void; flag: (k: string) => void; toggleRail: () => void; move: (d: number) => void }

/** A, F, ] and J/K (or arrows). Returns whether the key was used. */
function runKey(act: KeyAction, o: KeyCtx): boolean {
  switch (act) {
    case "approve": if (o.open && !o.isOk) o.approve(o.open.key); return !!o.open;
    case "flag": if (o.open) o.flag(o.open.key); return !!o.open;
    case "rail": if (narrow()) return false; o.toggleRail(); return true;
    default: o.move(act === "next" ? 1 : -1); return true;
  }
}

/** Escape closes a menu, or leaves the note. */
function escape(overlay: Overlay, close: () => void) {
  const ae = document.activeElement as HTMLElement | null;
  if (overlay) close();
  else if (ae?.id === "note") ae.blur();
}

function useReviewKeys(overlay: Overlay, close: () => void, ctx: KeyCtx) {
  useKeydown(useStable((e: KeyboardEvent) => {
    if (e.key === "Escape") return escape(overlay, close);
    const act = typing(e) ? null : keyAction(e.key, e.target === document.body);
    if (act && runKey(act, ctx)) e.preventDefault();
  }));
}

/** The menus and the glossary, one at a time. */
function Overlays({ overlay, data, model, manifest, code, gloss, view, close, setOverlay, switchBook, jump }: {
  overlay: Overlay; data: ViewerData; model: Model; manifest: Manifest; code: string; jump: (vid: string) => void;
  gloss: { q: string; f: GlossFilter; setQ: (q: string) => void; setF: (f: GlossFilter) => void };
  view: { view: View; focus: boolean; mech: boolean; setView: (v: View) => void; setFocus: (b: boolean) => void; setMech: (b: boolean) => void };
  close: () => void; setOverlay: (o: Overlay) => void; switchBook: (c: string) => void;
}) {
  switch (overlay) {
    case "gloss": return <><div className="scrim" id="scrim" onClick={close}></div><GlossarySheet data={data} model={model} {...gloss} close={close} jump={jump} /></>;
    case "run": return <RunPop data={data} />;
    case "books": return <BooksPop manifest={manifest} code={code} switchBook={(c) => { close(); switchBook(c); }} />;
    case "view": return <ViewMenu {...view} />;
    case "more": return <MoreMenu data={data} overlay={overlay} open={setOverlay} />;
    default: return null;
  }
}

const NO_RULES = {};
const openCount = (m: Model) => m.decs.filter((x) => x.d.status !== "resolved").length + m.words.filter((x) => x.w.status !== "resolved").length + m.props.length + m.drifts.filter((x) => x.f.status !== "resolved").length;
const callCount = (m: Model) => m.decs.length + m.words.length + m.props.length + m.drifts.length;

const callCard = (c: Call, api: CardApi) =>
  isWord(c) ? <WordCard key={c.key} x={c} api={api} /> : isProp(c) ? <ProposalCard key={c.key} x={c} api={api} /> : isDrift(c) ? <DriftCard key={c.key} x={c} api={api} /> : <DecisionCard key={c.key} x={c} api={api} />;

type CalibState = ReturnType<typeof useCalib>;

/** The decisions list: the judge's piles, or while calibrating, only the sample with the judge hidden. */
function Calls({ model, api, cal }: { model: Model; api: CardApi; cal: CalibState }) {
  const [scope, setScope] = useStored<Scope>("callscope", "book");
  const piles = piled(model.decs, model.words, model.props, model.drifts);
  const all = piles.flatMap((p) => p.calls);
  if (cal.calib) {
    const by = new Map(all.map((c) => [c.key, c]));
    return (
      <BlindContext.Provider value={!cal.finished}>
        <CalibHead c={cal.calib} stop={cal.stop} />
        {cal.calib.keys.map((k) => by.get(k)).filter((c): c is Call => !!c).map((c) => callCard(c, api))}
      </BlindContext.Provider>
    );
  }
  if (scope === "glossary") return <><ScopeSwitch scope={scope} set={setScope} model={model} /><GlossaryCalls model={model} api={api} /></>;
  const open = piles.filter((p) => p.pile !== "done").flatMap((p) => p.calls);
  return (
    <>
      <ScopeSwitch scope={scope} set={setScope} model={model} />
      {api.live && <CalibStart start={() => cal.start(open)} />}
      {piles.map(({ pile, calls }) => (
        <Fragment key={pile}>
          <PileHead pile={pile} calls={calls} api={api} />
          {calls.map((c) => callCard(c, api))}
        </Fragment>
      ))}
    </>
  );
}

type Scope = "book" | "glossary";

/** This book's decisions, or every glossary proposal in the Bible: the glossary is ruled once, for every book. */
function ScopeSwitch({ scope, set, model }: { scope: Scope; set: (s: Scope) => void; model: Model }) {
  if (!model.allProps.length) return null;
  return (
    <div className="seg scope" role="group" aria-label="Show">
      <button aria-pressed={scope === "book"} onClick={() => set("book")}>This book</button>
      <button aria-pressed={scope === "glossary"} onClick={() => set("glossary")}>Whole glossary <i>{model.allProps.length}</i></button>
    </div>
  );
}

const PAGE = 30;

/** Every proposal in the shared glossary by the judge's pile, found by its word, a page at a time. */
function GlossaryCalls({ model, api }: { model: Model; api: CardApi }) {
  const [q, setQ] = useState(""), [shown, setShown] = useState<Record<string, number>>({});
  const t = q.trim().toLowerCase();
  const piles = piled([], [], t ? model.allProps.filter((x) => x.g.kjv_form.toLowerCase().startsWith(t)) : model.allProps);
  return (
    <>
      <input className="gq" type="search" placeholder="Find a word" aria-label="Find a word" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
      {!piles.length && <p className="tierhelp">No proposal for “{q}”.</p>}
      {piles.map(({ pile, calls }) => {
        const n = shown[pile] ?? PAGE;
        return (
          <Fragment key={pile}>
            <PileHead pile={pile} calls={calls} api={api} />
            {calls.slice(0, n).map((c) => callCard(c, api))}
            {calls.length > n && <button className="grp grpbtn" onClick={() => setShown({ ...shown, [pile]: n + PAGE })}>Show {Math.min(PAGE, calls.length - n)} more of {calls.length - n}</button>}
          </Fragment>
        );
      })}
    </>
  );
}

/** The rail of checks: a side panel, a collapsed button, or a bottom sheet on narrow screens. */
function Rail({ nav, model, api, cal, railc, setRail, listRef, copied, left, doneEdits, flagged, changed, copy, children }: {
  nav: ReturnType<typeof useNav>; model: Model; api: CardApi; cal: CalibState; railc: boolean; setRail: (c: boolean) => void;
  listRef: RefObject<HTMLDivElement | null>; copied: boolean;
  left: number; doneEdits: number; flagged: number; changed: number; copy: () => void; children: ReactNode;
}) {
  const { groups, items } = model, { active, mode, tier } = nav;
  const card = (g: Group) => <GroupCard key={g.key} gr={g} api={api} />;
  const expand = () => { setRail(false); setTimeout(() => scrollCard(active, listRef.current), 50); };
  const openSheet = (e: { target: EventTarget }) => { if (narrow() && !(e.target as Element).closest("button")) nav.setSheetOpen(true); };
  return (
    <aside className={`side hasfoot${nav.sheetOpen ? " open" : ""}`} id="side" aria-label="Suggestions">
      <SheetHandle toggle={() => nav.setSheetOpen((o) => !o)} />
      <MiniRail left={left} expand={expand} />
      <div className="sh" onClick={openSheet}>
        <CollapseButton railc={railc} collapse={() => setRail(true)} />
        <Progress mode={mode} left={left} done={doneEdits} total={items.length} open={openCount(model)} back={() => nav.pickMode("review")} />
        {mode === "review" ? <Steps groups={groups} tier={tier} status={api.status} pick={nav.pickTier} /> : <div className="steps" id="steps"></div>}
      </div>
      <div className="list" id="list" ref={listRef}>
        {mode === "calls"
          ? <Calls model={model} api={api} cal={cal} />
          : <TierList tier={tier} groups={groups} active={active} status={api.status} left={left} flagged={flagged} showDone={nav.showDone} toggleDone={() => nav.setShowDone((s) => !s)} card={card} />}
        {children}
      </div>
      <Foot mode={mode} decisions={callCount(model)} open={openCount(model)} flagged={flagged} changed={changed} copied={copied} copy={copy} showCalls={() => nav.pickMode("calls")} />
    </aside>
  );
}

/** The calibration sample, kept in the browser per run, and noting each answer the person saves to it. */
function useCalib(runId: string) {
  const [calib, setCalib] = useStored<Calib | null>("calib:" + runId, null);
  const finished = !!calib && calib.keys.every((k) => calib.mine[k]);
  const start = (open: Call[]) => setCalib(drawSample(runId, open, callLabel));
  const stop = () => setCalib(null);
  const note = (saveKey: string, norm: Norm) => {
    const k = cardKey(saveKey);
    if (calib && calib.keys.includes(k)) setCalib({ ...calib, mine: { ...calib.mine, [k]: { norm, at: Date.now() } } });
  };
  return { calib, finished, start, stop, note };
}

/** The saves the cards make, noting each one in the calibration sample once the run holds it. */
function noted(dec: ReturnType<typeof useDecisions>, model: Model, cal: CalibState) {
  if (!cal.calib) return {};
  const then = async (ok: Promise<boolean>, key: string, norm: () => Norm) => { const saved = await ok; if (saved) cal.note(key, norm()); return saved; };
  return {
    save: (key: string, list: Answer[], word?: { batch: string; question: string }, bulk?: boolean) => then(dec.save(key, list, word, bulk), key, () => normAnswers(list)),
    rule: (key: string, list: GlossaryRuling[]) => then(dec.rule(key, list), key, () => normRulings(list)),
    drift: (key: string, group: string, list: DriftAnswer[]) => then(dec.drift(key, group, list), key, () => normDrift(model.drifts.find((x) => x.key === key)!.f, list)),
  };
}

/** Saving the cards' answers, and the calibration sample that notes them. */
function useSaves(runId: string, reload: () => Promise<void>, model: Model) {
  const dec = useDecisions(runId, reload), cal = useCalib(runId);
  return { dec, cal, saves: noted(dec, model, cal) };
}

/** The open menu or sheet, and what the glossary is showing. */
function useOverlays() {
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [q, setQ] = useState(""), [f, setF] = useState<GlossFilter>("all");
  const close = useCallback(() => setOverlay(null), []);
  const toggle = (o: Overlay) => setOverlay((cur) => (cur === o ? null : o));
  const openGloss = (term: string) => { setQ(term); setF("all"); setOverlay("gloss"); };
  useOutsideClose(overlay, close);
  return { overlay, setOverlay, close, toggle, openGloss, gloss: { q, f, setQ, setF } };
}

/** On open: a #v-PHP-1-1 link jumps to its verse; otherwise bring the first check into view. */
function useOpening(jump: (vid: string) => void, active: string | null) {
  const start = useStable(() => {
    const h = location.hash.slice(1);
    if (h.startsWith("v-")) return jump(h.slice(2).replace(/-/g, "."));
    const t = setTimeout(() => scrollDoc(active), 50);
    return () => clearTimeout(t);
  });
  useEffect(() => start(), [start]);
}

type ReviewState = ReturnType<typeof useReview>;
type Nav = ReturnType<typeof useNav>;

/** How the text is shown, and whether the rail is collapsed. Saved in the browser, except routine updates. */
function useSettings() {
  const [view, setView] = useStored<View>("view2", "clean");
  const [focus, setFocus] = useStored("focus", true);
  const [railc, setRail] = useStored("railc", false);
  const [mech, setMech] = useStored("mech", true);
  return { view, setView, focus, setFocus, railc, setRail, mech, setMech };
}

/** Approve, flag and jump: what the cards and the keyboard both do. */
function useActions(rv: ReviewState, nav: Nav, close: () => void) {
  const [focusNote, setFocusNote] = useState(0);
  const approve = (k: string) => nav.advance(k, rv.mark(k, "ok"));
  const flag = (k: string) => { rv.mark(k, rv.status(k) === "flag" ? null : "flag"); setFocusNote((n) => n + 1); };
  const jump = useStable((vid: string) => {
    close();
    const el = document.getElementById(verseDomId(vid));
    if (el) return flashVerse(el);
    // A verse in another book: the address opens that book at the verse.
    const h = "#v-" + vid.replace(/\./g, "-");
    if (location.hash !== h) location.hash = h;
  });
  const onPick = useStable((key: string, from: "doc" | "mark") => nav.setActive(key, from));
  return { focusNote, approve, flag, jump, onPick };
}

function keyCtx(model: Model, rv: ReviewState, nav: Nav, act: ReturnType<typeof useActions>, toggleRail: () => void): KeyCtx {
  const open = nav.active ? model.groupBy.get(nav.active) : undefined;
  return { open, isOk: rv.status(open?.key ?? "") === "ok", approve: act.approve, flag: act.flag, toggleRail, move: nav.move };
}

function cardHandlers(model: Model, rv: ReviewState, nav: Nav, openGloss: (q: string) => void) {
  return {
    setNote: rv.setNote,
    note: (k: string) => rv.review[k]?.note ?? "",
    open: (k: string) => nav.setActive(k, "card"),
    undo: (k: string) => { rv.mark(k, null); },
    gloss: (id: string) => openGloss(model.gloss.get(id)?.kjv_form || ""),
  };
}

const viewSetter = (setView: (v: View) => void, close: () => void) => (v: View) => { setView(v); close(); };

/** The rail folds away on wide screens only. */
const shellClass = (railc: boolean, isNarrow: boolean) => (railc && !isNarrow ? "shell railc" : "shell");

/** The review message Copy sends: flags, notes, and answers to escalated passages. */
const messageOf = (data: ViewerData, review: Review, t: ReturnType<typeof tally>, answers: Answers) =>
  messageText({ runId: data.run.id, book: data.book, review, flagged: t.flagged, changed: t.changed, answers });

export function Viewer({ data, manifest, code, switchBook, live, reload }: {
  data: ViewerData; manifest: Manifest; code: string; switchBook: (c: string) => void; live: boolean; reload: () => Promise<void>;
}) {
  const model = useMemo(() => buildModel(data), [data]);
  const R = data.run;
  const rv = useReview(R.id, model.ordered), { status, review } = rv;
  const { dec, cal, saves } = useSaves(R.id, reload, model), { answers } = dec;
  const set = useSettings(), { view, focus, mech, railc, setRail } = set;
  const nav = useNav(model, review, setRail), { active } = nav;
  const ov = useOverlays(), { overlay, close } = ov;
  const cp = useCopy(), isNarrow = useNarrow();
  const act = useActions(rv, nav, close);
  useReviewKeys(overlay, close, keyCtx(model, rv, nav, act, () => setRail(!railc)));
  useOpening(act.jump, active);

  const t = tally(model, review, answers);
  const copy = () => cp.copy(messageOf(data, review, t, answers));
  const api: CardApi = {
    ...act, data, model, active, status, ...dec, ...saves, live, copy: cp.copy,
    ...cardHandlers(model, rv, nav, ov.openGloss),
  };
  const setView = viewSetter(set.setView, close);
  const jump = act.jump;

  return (
    <RulesContext.Provider value={data.rules ?? NO_RULES}>
      <TopBar code={code} view={view} overlay={overlay} toggle={ov.toggle} />
      <div className={shellClass(railc, isNarrow)}>
        <div className="docwrap" id="docwrap">
          <Doc data={data} model={model} view={view} mech={mech} focus={focus} active={active} status={status} onPick={act.onPick} />
        </div>
        <Rail
          nav={nav} model={model} api={api} cal={cal} railc={railc} setRail={setRail} listRef={nav.list} copied={cp.copied}
          left={t.left} doneEdits={t.doneEdits} flagged={t.flagged.length} changed={t.changed.length} copy={copy}
        >
          {cp.fallback !== null && <CopyFallback text={cp.fallback} />}
        </Rail>
      </div>
      <Overlays
        overlay={overlay} data={data} model={model} manifest={manifest} code={code} jump={jump} close={close} setOverlay={ov.setOverlay}
        switchBook={switchBook} gloss={ov.gloss} view={{ view, focus, mech, setView, setFocus: set.setFocus, setMech: set.setMech }}
      />
    </RulesContext.Provider>
  );
}
