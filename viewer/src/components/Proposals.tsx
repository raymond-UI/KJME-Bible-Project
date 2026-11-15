// A form's proposed glossary entries, one card per form: approve each, reject it, or approve it only where the
// person says. The judge's rulings fill the card only when the person uses them.
import { useState } from "react";
import { judgeRulings } from "../judged";
import type { ProposalItem } from "../model";
import type { GlossaryProposal, GlossaryRuling } from "../types";
import { CallCard, type CardApi } from "./Cards";
import { JudgeNote } from "./Judge";

type Entry = GlossaryProposal["entries"][number];
type Draft = Record<string, { verdict: GlossaryRuling["verdict"]; when: string }>;

const shown = (u: string, kjv: string) => (u === "KEEP" ? `keep “${kjv}”` : `“${u}”`);

/** The rulings a draft sends, or null while an entry is unruled or a narrowing says nowhere. */
export function draftRulings(g: GlossaryProposal, draft: Draft): GlossaryRuling[] | null {
  const out = g.entries.map((e) => {
    const d = draft[e.id];
    if (!d) return null;
    if (d.verdict !== "narrow") return { id: e.id, verdict: d.verdict };
    return d.when.trim() ? { id: e.id, verdict: d.verdict, applies_when: d.when.trim() } : null;
  });
  return out.every(Boolean) ? (out as GlossaryRuling[]) : null;
}

/** What the entry proposes, where it applies, and the verses it was seen in. */
function EntryHead({ g, e, api }: { g: GlossaryProposal; e: Entry; api: CardApi }) {
  const sense = e.sense.toLowerCase() === e.update.toLowerCase() ? "" : ` ${e.sense}`;
  const where = e.applies_when && `When ${e.applies_when}${e.not_when ? `. Not when ${e.not_when}` : ""}`;
  return (
    <>
      <p className="gp"><b>{shown(e.update, g.kjv_form)}</b>{sense}</p>
      {where && <p className="ctx2">{where}</p>}
      {e.examples.map((x) => <p key={x.id} className="qv"><button className="r lnk" onClick={() => api.jump(x.id)}>{x.ref}</button>{x.kjv ?? ""}</p>)}
    </>
  );
}

function Verdict({ name, label, on, pick }: { name: string; label: string; on: boolean; pick: () => void }) {
  return <label className={`row${on ? " on" : ""}`}><input type="radio" name={name} checked={on} onChange={pick} /><span className="w">{label}</span></label>;
}

/** Approve only where the person says: the narrowing, typed beside its radio. */
function Narrow({ name, e, when, on, set }: { name: string; e: Entry; when: string; on: boolean; set: (when: string) => void }) {
  return (
    <label className={`row${on ? " on" : ""}`}>
      <input type="radio" name={name} checked={on} onChange={() => set(when)} />
      <input className="otherw" type="text" placeholder="Only when" aria-label={`Approve “${e.update}” only when`}
        value={on ? when : ""} onFocus={() => { if (!on) set(when); }} onChange={(ev) => set(ev.currentTarget.value)} />
    </label>
  );
}

function EntryRuling({ g, e, d, set, api }: { g: GlossaryProposal; e: Entry; d: Draft[string] | undefined; set: (d: Draft[string]) => void; api: CardApi }) {
  const name = `gr-${e.id}`, verdict = d?.verdict, when = d ? d.when : e.applies_when ?? "";
  const to = (v: GlossaryRuling["verdict"]) => () => set({ verdict: v, when });
  return (
    <fieldset className="qb" aria-label={`“${g.kjv_form}” as ${e.update}`}>
      <EntryHead g={g} e={e} api={api} />
      <div className="rows">
        <Verdict name={name} label="Approve" on={verdict === "approve"} pick={to("approve")} />
        <Narrow name={name} e={e} when={when} on={verdict === "narrow"} set={(w) => set({ verdict: "narrow", when: w })} />
        <Verdict name={name} label="Reject" on={verdict === "reject"} pick={to("reject")} />
      </div>
    </fieldset>
  );
}

function RulingSave({ k, list, api }: { k: string; list: GlossaryRuling[] | null; api: CardApi }) {
  const busy = api.saving === k, err = api.saveErrors[k], done = api.savedOnly[k];
  if (done) return <p className="err" role="status">{done}</p>;
  const go = () => {
    if (!list) return;
    if (api.live) void api.rule(k, list);
    else api.copy(`bun src/cli.ts glossary-rule --run ${api.data.run.id} --rulings '${JSON.stringify(list)}'`);
  };
  return (
    <>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="acts"><button className="act sv" disabled={!list || busy} onClick={go}>{busy ? "Saving…" : api.live ? "Save rulings" : "Copy command"}</button></div>
    </>
  );
}

function OpenProposal({ x, api }: { x: ProposalItem; api: CardApi }) {
  const g = x.g, [draft, setDraft] = useState<Draft>({});
  const use = () => setDraft(Object.fromEntries((judgeRulings(g) ?? []).map((r) => [r.id, { verdict: r.verdict, when: r.applies_when ?? "" }])));
  return (
    <>
      {g.existing.length > 0 && <p className="ctx2">Already: {g.existing.map((e) => `${shown(e.update, g.kjv_form)}${e.status === "ratified" ? "" : ` (${e.status})`}`).join(", ")}</p>}
      <JudgeNote c={x} use={use} />
      {g.entries.map((e) => <EntryRuling key={e.id} g={g} e={e} d={draft[e.id]} set={(d) => setDraft({ ...draft, [e.id]: d })} api={api} />)}
      <RulingSave k={x.key} list={draftRulings(g, draft)} api={api} />
    </>
  );
}

export function ProposalCard({ x, api }: { x: ProposalItem; api: CardApi }) {
  const g = x.g;
  return (
    <CallCard k={x.key} done={false} api={api} sum={<b>“{g.kjv_form}” → {g.entries.map((e) => shown(e.update, g.kjv_form)).join(", ")}</b>} where="Glossary">
      {() => <div className="cb"><OpenProposal x={x} api={api} /></div>}
    </CallCard>
  );
}
