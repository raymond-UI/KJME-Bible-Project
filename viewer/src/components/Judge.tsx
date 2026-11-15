// The blind judge's answer on an open card, and the pile headers of the decisions list. The person rules: the
// judge's answer goes into the card only when they use it, and the bulk confirm asks twice.
import { useState } from "react";
import { isProp, isWord, judgeAnswers, judgeOf, judgeReady, judgeRulings, judgeSummary, PILES, sureness, type Call } from "../judged";
import type { Pile } from "../types";
import type { CardApi } from "./Cards";

/** What the judge would answer, why, and how sure it is. */
export function JudgeNote({ c, use }: { c: Call; use: () => void }) {
  const j = judgeOf(c);
  if (!j) return null;
  return (
    <div className={`judge p-${j.pile}`}>
      <p className="jl"><b>Judge</b><span>{judgeSummary(c)}</span><span className="js">{sureness(j)}</span></p>
      <p className="jr">{j.reason}</p>
      {j.rule && <p className="jrule">{j.rule}</p>}
      {judgeReady(c) && <div className="acts"><button className="act" onClick={use}>Use this answer</button></div>}
    </div>
  );
}

/** Save each card's judged answer in turn, through the harness, as the person's. */
async function confirmAll(calls: Call[], api: CardApi) {
  for (const c of calls) {
    if (isProp(c)) { const r = judgeRulings(c.g); if (r) await api.rule(c.key, r); continue; }
    const list = judgeAnswers(c);
    if (!list) continue;
    if (isWord(c)) await api.save(c.key, list, { batch: c.w.verses[0]!.batch, question: c.w.id });
    else await api.save(c.d.batch, list);
  }
}

/** A pile's name and what to do with it; on the sure-and-agrees pile, confirming every card at once. */
export function PileHead({ pile, calls, api }: { pile: Pile | "unjudged" | "done"; calls: Call[]; api: CardApi }) {
  const [asking, setAsking] = useState(false);
  const p = PILES.find(([k]) => k === pile);
  const ready = calls.filter(judgeReady);
  const label = p?.[1] ?? (pile === "done" ? "Decided" : "Not judged");
  return (
    <div className="pile">
      <p className="grp">{label} <i>{calls.length}</i></p>
      {p && <p className="tierhelp">{p[2]}</p>}
      {pile === "confirm" && api.live && ready.length > 0 && (
        <div className="acts">
          {asking
            ? <><button className="act ok" disabled={!!api.saving} onClick={() => { setAsking(false); void confirmAll(ready, api); }}>Yes, save all {ready.length} as mine</button><button className="lnk" onClick={() => setAsking(false)}>Cancel</button></>
            : <button className="act ok" disabled={!!api.saving} onClick={() => setAsking(true)}>Confirm all {ready.length}</button>}
        </div>
      )}
    </div>
  );
}
