// The blind judge's answer on an open card, and the pile headers of the decisions list. The person rules: the
// judge's answer goes into the card only when they use it, and the bulk confirm asks twice.
import { createContext, useContext, useState } from "react";
import { isDrift, isProp, isWord, judgeAnswers, judgeDrift, judgeOf, judgeReady, judgeRulings, judgeSummary, PILES, sureness, type Call } from "../judged";
import type { Pile } from "../types";
import type { CardApi } from "./Cards";

/** Whether the judge is hidden, while the person answers a calibration sample blind. */
export const BlindContext = createContext(false);

/** What the judge would answer, why, and how sure it is. */
export function JudgeNote({ c, use }: { c: Call; use: () => void }) {
  const j = judgeOf(c), blind = useContext(BlindContext);
  if (!j || blind) return null;
  return (
    <div className={`judge p-${j.pile}`}>
      <p className="jl"><b>Judge</b><span>{judgeSummary(c)}</span><span className="js">{sureness(j)}</span></p>
      <p className="jr">{j.reason}</p>
      {j.rule && <p className="jrule">{j.rule}</p>}
      {judgeReady(c) && <div className="acts"><button className="act" onClick={use}>Use this answer</button></div>}
    </div>
  );
}

/** Save one card's judged answer as the person's, if the judge gave a complete one, marked as confirmed in bulk. */
async function confirmOne(c: Call, api: CardApi) {
  if (isProp(c)) { const r = judgeRulings(c.g); return r && api.rule(c.key, r); }
  if (isDrift(c)) { const a = judgeDrift(c.f); return a && api.drift(c.key, c.f.id, a); }
  const list = judgeAnswers(c);
  if (!list) return;
  return isWord(c) ? api.save(c.key, list, { batch: c.w.verses[0]!.batch, question: c.w.id }, true) : api.save(c.d.batch, list, undefined, true);
}

/** Save each card's judged answer in turn, through the harness, as the person's. */
async function confirmAll(calls: Call[], api: CardApi) {
  for (const c of calls) await confirmOne(c, api);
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
