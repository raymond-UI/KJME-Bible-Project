// Rail cards: one per group of identical edits, and one per passage decision.
import { useEffect, useRef, type ReactNode } from "react";
import type { Choice, DriftAnswer, GlossaryRuling, PassageDecision, Question, ViewerData } from "../types";
import { answersFor, decisionLine, partsFor, pickOf, storedPick, type Answer, type Answers, type Pick } from "../answers";
import { groupLabel, who, type DecisionItem, type Group, type Item, type Model } from "../model";
import type { Status } from "./Doc";
import { Diff, HowDecided, PlainRuns, Reason, Snippet } from "./bits";
import { Prose } from "./Rules";
import { JudgeNote } from "./Judge";
import { judgeHeldPick } from "../judged";

export interface CardApi {
  data: ViewerData;
  model: Model;
  active: string | null;
  status: (key: string) => Status;
  note: (key: string) => string;
  answers: Answers;
  /** Whether Save can resolve passages (the dev server, on this machine); otherwise the card copies the answers. */
  live: boolean;
  saving: string | null;
  saveErrors: Record<string, string>;
  /** Passages saved to the run whose viewer file failed to update, and what to do about it. */
  savedOnly: Record<string, string>;
  focusNote: number;
  open: (key: string) => void;
  approve: (key: string) => void;
  flag: (key: string) => void;
  undo: (key: string) => void;
  setNote: (key: string, text: string) => void;
  pickAnswer: (batch: string, q: Question, p: Pick) => void;
  /** Several picks in one passage at once (the judge's answer, used). */
  pickAll: (batch: string, picks: [Question, Pick][]) => void;
  /** `bulk`: saved with many others by confirming the judge's answers at once, not ruled alone. */
  save: (key: string, answers: Answer[], word?: { batch: string; question: string }, bulk?: boolean) => Promise<boolean>;
  /** Rule on a form's proposed glossary entries. */
  rule: (key: string, rulings: GlossaryRuling[]) => Promise<boolean>;
  /** Rule on a drift group: how its form reads in each verse shown. */
  drift: (key: string, group: string, answers: DriftAnswer[]) => Promise<boolean>;
  copy: (text: string) => void;
  jump: (vid: string) => void;
  gloss: (id: string) => void;
}

function SingleExtras({ it, api }: { it: Item; api: CardApi }) {
  const { v, c } = it, b = api.data.batches[v.batch];
  const ev = (c.evidence ?? []).map((e, i) => {
    const l = api.data.lookups[e.lookup_id];
    return <p key={i} className="ev"><Prose text={e.note ?? ""} />{l ? "\n\n" + l.summary : ""}</p>;
  });
  const cands = (b?.candidates ?? []).filter((x) => x.verses[v.id]);
  const win = b?.decision?.winner;
  const rat = b?.decision?.rationale;
  return (
    <>
      {ev.length > 0 && <details className="dd" name="more"><summary>Evidence</summary><div className="dd-b">{ev}</div></details>}
      {cands.length > 0 && (
        <details className="dd" name="more">
          <summary>Compare {cands.length} translations</summary>
          <div className="dd-b">
            {cands.map((x) => (
              <div key={x.id} className={`cand${x.id === win ? " win" : ""}`}>
                <div className="w">
                  <b style={{ color: "var(--ink)" }}>{who(x.author)}</b>
                  {x.id === win && <span className="tag ok">Chosen</span>}
                  {(b.reviews ?? []).map((r) => {
                    const g = r.candidates[x.id];
                    if (!g) return null;
                    const f = g.gates.G1 === "fail";
                    return <span key={r.reviewer} className={`tag ${f ? "bad" : "ok"}`}>{who(r.reviewer)} {f ? "✗" : "✓"}</span>;
                  })}
                </div>
                <div className="t"><PlainRuns runs={x.verses[v.id].runs} /></div>
              </div>
            ))}
          </div>
        </details>
      )}
      {rat && <details className="dd" name="more"><summary>Why this passage reads this way</summary><div className="dd-b"><p className="ev"><Prose text={rat} /></p></div></details>}
    </>
  );
}

function Actions({ gr, api }: { gr: Group; api: CardApi }) {
  const st = api.status(gr.key), n = gr.items.length;
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (api.focusNote && st === "flag") ref.current?.focus(); }, [api.focusNote, st]);
  if (st === "ok") return (
    <div className="acts"><span className="done-l">✓ Approved{n > 1 ? ` in all ${n} places` : ""}</span><button className="lnk" onClick={() => api.undo(gr.key)}>Undo</button></div>
  );
  const flagged = st === "flag";
  return (
    <>
      <div className="acts">
        <button className="act ok" aria-keyshortcuts="A" onClick={() => api.approve(gr.key)}>{n > 1 ? `Approve all ${n}` : "Looks right"} <kbd>A</kbd></button>
        <button className={`act fl${flagged ? " on" : ""}`} aria-keyshortcuts="F" onClick={() => api.flag(gr.key)}>{flagged ? "Flagged" : "Flag"} <kbd>F</kbd></button>
      </div>
      {flagged && (
        <textarea ref={ref} className="noteb" id="note" rows={2} placeholder="What's wrong? (optional)"
          defaultValue={api.note(gr.key)} onInput={(e) => api.setNote(gr.key, e.currentTarget.value)} />
      )}
    </>
  );
}

function GroupBody({ gr, api }: { gr: Group; api: CardApi }) {
  const one = gr.items.length === 1, it = gr.items[0], g = gr.gloss;
  let mid;
  if (gr.key === "routine") {
    const pairs = [...new Map(gr.items.map((x) => [x.c.kjv.toLowerCase() + "→" + x.c.update, x])).values()];
    mid = (
      <>
        <p className="why">Old pronouns, verb endings and spellings that follow a fixed table. The meaning does not change.</p>
        <div className="pairs">{pairs.map((x) => <span key={x.key}><Diff a={x.c.kjv} b={x.c.update} /></span>)}</div>
      </>
    );
  } else {
    mid = (
      <>
        <div className="big"><span className="old">{it.c.kjv || "∅"}</span><span className="ar">→</span><span className="new">{it.c.update || "removed"}</span></div>
        <p className="why"><Reason text={it.c.reason} /></p>
      </>
    );
  }
  return (
    <div className="cb">
      {mid}
      {one
        ? <p className="ctx"><Snippet v={it.v} cid={it.c.id} /></p>
        : (
          <div className="places">
            {gr.items.map((x) => (
              <button key={x.key} className="place" onClick={() => api.jump(x.v.id)}><span className="ref">{x.v.ch}:{x.v.v}</span><span><Snippet v={x.v} cid={x.c.id} /></span></button>
            ))}
          </div>
        )}
      <div className="meta">
        {g && <button className="tag" onClick={() => api.gloss(g.id)}>Glossary · {g.status}</button>}
        {one ? <HowDecided b={api.data.batches[it.v.batch]} /> : <span>{gr.items.length} places</span>}
      </div>
      <Actions gr={gr} api={api} />
      {one && gr.key !== "routine" && <SingleExtras it={it} api={api} />}
    </div>
  );
}

export function GroupCard({ gr, api }: { gr: Group; api: CardApi }) {
  const on = api.active === gr.key, st = api.status(gr.key), n = gr.items.length;
  const ref = n > 1 ? `×${n}` : `${gr.items[0].v.ch}:${gr.items[0].v.v}`;
  const mark = st === "ok" ? <span className="chk">✓</span> : st === "flag" ? <span className="flg">!</span> : <span className={`dot c-${gr.color}`}></span>;
  return (
    <div className={`card${on ? " on" : ""}${st === "ok" ? " ok" : ""}`} data-card={gr.key}>
      <button className="card-h" aria-expanded={on} onClick={() => api.open(gr.key)}>
        {mark}
        <span className="sum">{on ? <span className={`lab c-${gr.color}`}>{groupLabel(gr)}</span> : gr.key === "routine" ? <b>Routine forms</b> : <Diff a={gr.c.kjv} b={gr.c.update} />}</span>
        <span className="ref">{ref}</span>
      </button>
      {on && <GroupBody gr={gr} api={api} />}
    </div>
  );
}

const quoted = (d: PassageDecision) => [...new Set(d.questions.map((q) => q.kjv))].map((w) => `“${w}”`).join(", ");

/** The verse as the pick would have it, the answered words marked. */
function VerseLine({ q, p }: { q: Question; p: Pick }) {
  const [a, w, b] = partsFor(q, p);
  return <p className="qv"><span className="r">{q.ref}</span>{a}<mark>{w}</mark>{b}</p>;
}

/** One way to answer: the wording, who backs it, and the reviewers' objections once it is picked. */
function ChoiceRow({ q, c, name, on, pick }: { q: Question; c: Choice; name: string; on: boolean; pick: () => void }) {
  return (
    <>
      <label className={`row${on ? " on" : ""}`}>
        <input type="radio" name={name} checked={on} onChange={pick} />
        <span className="w">{c.wording === null ? <>Keep “{q.kjv}”</> : c.wording}</span>
        {c.recommended && <span className="rec">Recommended</span>}
        <span className="by">{c.from.join(", ")}</span>
      </label>
      {on && c.objections.map((o) => <p key={o.reviewer} className="obj"><b>{o.reviewer}</b> objects: <Prose text={o.note} /></p>)}
    </>
  );
}

/** One disputed span: the verse with the pick in it, every choice, and a field for other wording. */
function QuestionBlock({ d, q, qi, api }: { d: PassageDecision; q: Question; qi: number; api: CardApi }) {
  // The verse shows the pick, else the recommendation; a radio is checked only once the reader picks (A1-16b).
  const p = pickOf(api.answers, d, qi), mine = storedPick(api.answers, d.batch, q), name = `${d.batch}-${qi}`;
  const other = mine && "other" in mine ? mine.other : "";
  const set = (x: Pick) => api.pickAnswer(d.batch, q, x);
  return (
    <fieldset className="qb" aria-label={`“${q.kjv}” in ${q.ref}`}>
      <VerseLine q={q} p={p} />
      <div className="rows">
        {q.choices.map((c, i) => <ChoiceRow key={i} q={q} c={c} name={name} on={!!mine && "i" in mine && mine.i === i} pick={() => set({ i })} />)}
        <label className={`row${mine && "other" in mine ? " on" : ""}`}>
          <input type="radio" name={name} checked={!!mine && "other" in mine} onChange={() => set({ other })} />
          <input className="otherw" type="text" placeholder="Other wording" aria-label={`Other wording for “${q.kjv}”`}
            value={other} onFocus={() => { if (!mine || !("other" in mine)) set({ other }); }} onChange={(e) => set({ other: e.currentTarget.value })} />
        </label>
      </div>
    </fieldset>
  );
}

/** A decided passage: the verse as it now reads, and who decided. */
function Decided({ d }: { d: PassageDecision }) {
  return (
    <>
      {d.questions.map((q, qi) => <VerseLine key={qi} q={q} p={{ i: Math.max(0, q.chosen) }} />)}
      {!d.questions.length && <p className="ctx2">{d.question}</p>}
      <p className="done-l">{d.resolved_by ? `Decided by ${d.resolved_by}` : "Decided"}</p>
    </>
  );
}

/** Edits in the passage that no question is about. */
function Settled({ d, api }: { d: PassageDecision; api: CardApi }) {
  if (!d.settled.length) return null;
  const ref = (vid: string) => { const v = api.model.byId.get(vid); return v ? `${v.ch}:${v.v}` : vid; };
  return (
    <details className="dd" name="more">
      <summary>{d.settled.length} settled {d.settled.length === 1 ? "edit" : "edits"}</summary>
      <div className="dd-b">{d.settled.map((c, i) => <span key={i} className="setl"><span className="r">{ref(c.verse)}</span><Diff a={c.from} b={c.to} /></span>)}</div>
    </details>
  );
}

/** Save through the dev server, or copy the answers when the viewer cannot save. */
function SaveBar({ d, api }: { d: PassageDecision; api: CardApi }) {
  const list = answersFor(d, api.answers), busy = api.saving === d.batch, err = api.saveErrors[d.batch], done = api.savedOnly[d.batch];
  if (done) return <p className="err" role="status">{done}</p>;
  const go = () => {
    if (!list) return;
    if (api.live) api.save(d.batch, list);
    else api.copy(decisionLine(d, api.answers));
  };
  return (
    <>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="acts">
        <button className="act sv" disabled={!list || busy} onClick={go}>{busy ? "Saving…" : api.live ? "Save decision" : "Copy decision"}</button>
      </div>
    </>
  );
}

/**
 * An open passage with no wording to pick (no eligible candidate, or a question the run could not tie to words):
 * how to answer it, since the viewer has nothing to save (A1-16d). The card's header carries the question.
 */
function OpenWithoutWords({ d, run }: { d: PassageDecision; run: string }) {
  return (
    <p className="done-l">Open. Answer it in harness/: <code>bun src/cli.ts resolve --run {run} --batch {d.batch} --select recommended</code>, or a candidate id.</p>
  );
}

function OpenBody({ d, api }: { d: PassageDecision; api: CardApi }) {
  if (!d.questions.length) return <OpenWithoutWords d={d} run={api.data.run.id} />;
  const useJudge = () => api.pickAll(d.batch, d.questions.flatMap((q) => { const p = judgeHeldPick(d, q); return p ? [[q, p] as [Question, Pick]] : []; }));
  return (
    <>
      <JudgeNote c={{ key: `d|${d.batch}`, d }} use={useJudge} />
      {d.questions.map((q, qi) => <QuestionBlock key={qi} d={d} q={q} qi={qi} api={api} />)}
      <Settled d={d} api={api} />
      <SaveBar d={d} api={api} />
    </>
  );
}

function DecisionBody({ x, api }: { x: DecisionItem; api: CardApi }) {
  const d = x.d;
  return (
    <div className="cb">
      {d.context && <p className="ctx2">{d.context}</p>}
      {d.status === "resolved" ? <><Decided d={d} /><Settled d={d} api={api} /></> : <OpenBody d={d} api={api} />}
    </div>
  );
}

/** A card the person answers (a passage or a doubted word): a header that opens it, and its body when open. */
export function CallCard({ k, done, api, sum, where, children }: { k: string; done: boolean; api: CardApi; sum: ReactNode; where: ReactNode; children: () => ReactNode }) {
  const on = api.active === k;
  return (
    <div className={`card${on ? " on" : ""}${done ? " ok" : ""}`} data-card={k}>
      <button className="card-h" aria-expanded={on} onClick={() => api.open(k)}>
        {done ? <span className="chk">✓</span> : <span className="dot c-call"></span>}
        <span className="sum">{sum}</span>
        <span className="ref">{where}</span>
      </button>
      {on && children()}
    </div>
  );
}

export function DecisionCard({ x, api }: { x: DecisionItem; api: CardApi }) {
  const d = x.d;
  return (
    <CallCard k={x.key} done={d.status === "resolved"} api={api} sum={d.questions.length ? <b>{quoted(d)}</b> : d.question} where={d.focus}>
      {() => <DecisionBody x={x} api={api} />}
    </CallCard>
  );
}
