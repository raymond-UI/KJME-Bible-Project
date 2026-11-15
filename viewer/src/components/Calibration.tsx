// The calibration sample's head in the decisions list: start it, see how far along it is, and once every card is
// answered, how often the person and the hidden judge agreed.
import { report, type Calib } from "../calibrate";
import { PILES } from "../judged";

const pileName = (p: string) => PILES.find(([k]) => k === p)?.[1] ?? p;

export function CalibStart({ start }: { start: () => void }) {
  return (
    <div className="pile">
      <div className="acts"><button className="act" onClick={start}>Calibrate the judge</button></div>
      <p className="tierhelp">Answer 20 random cards with the judge hidden, then see how often you agreed.</p>
    </div>
  );
}

function Report({ c }: { c: Calib }) {
  const r = report(c);
  return (
    <>
      <p className="grp">Agreed with the judge on {r.agreed} of {r.done}</p>
      {r.byPile.map((p) => <p key={p.pile} className="tierhelp">{pileName(p.pile)}: {p.agreed} of {p.done}</p>)}
      {r.secs !== null && <p className="tierhelp">About {r.secs} seconds a card</p>}
      {r.differ.map((d) => <p key={d.key} className="ctx2"><b>{d.label}</b> Judge: {d.summary}</p>)}
    </>
  );
}

export function CalibHead({ c, stop }: { c: Calib; stop: () => void }) {
  const r = report(c), finished = r.done === r.total;
  return (
    <div className="pile">
      {finished ? <Report c={c} /> : <p className="grp">Calibration, judge hidden <i>{r.done} of {r.total}</i></p>}
      <div className="acts"><button className="lnk" onClick={stop}>{finished ? "Done" : "Stop and show the judge"}</button></div>
    </div>
  );
}
