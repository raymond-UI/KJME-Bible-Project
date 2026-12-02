// A form's proposed glossary entries, one card per form: approve each, reject it, or approve it only where the
// person says. The judge's rulings fill the card only when the person uses them.
import { useContext, useState } from "react";
import { entryRuling, judgeRulings } from "../judged";
import type { ProposalItem } from "../model";
import type { GlossaryProposal, GlossaryRuling } from "../types";
import { CallCard, type CardApi } from "./Cards";
import { BlindContext, JudgeNote } from "./Judge";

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

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A verse with the form marked where it occurs. */
function Marked({ text, form }: { text: string; form: string }) {
  const parts = text.split(new RegExp(`\\b(${esc(form)})\\b`, "i"));
  return <>{parts.map((t, i) => (i % 2 ? <mark key={i}>{t}</mark> : t))}</>;
}

/** Glossary ids in an entry's text, as the reader knows them: g-ought-keep becomes “ought” kept. */
export function readable(text: string, g: GlossaryProposal): string {
  const all = [...g.existing, ...g.entries];
  return text.replace(/\bg-[a-z0-9-]+/gi, (id) => {
    const e = all.find((x) => x.id === id);
    return !e ? id : e.update === "KEEP" ? `“${g.kjv_form}” kept` : `“${g.kjv_form}” → “${e.update}”`;
  });
}

const JVERB = { approve: "approves", reject: "rejects", narrow: "approves only" } as const;

/** What the judge said of this entry, in a few words. */
function JudgeSays({ g, e }: { g: GlossaryProposal; e: Entry }) {
  const blind = useContext(BlindContext);
  if (blind || !g.judge) return null;
  const r = entryRuling(g, e.id);
  return <span className={`jsays${r ? ` v-${r.verdict}` : ""}`}>{r ? `Judge ${JVERB[r.verdict]}` : "Judge: no ruling"}</span>;
}

/** What the entry proposes, where it applies, and the verses it was seen in. */
function EntryHead({ g, e, api }: { g: GlossaryProposal; e: Entry; api: CardApi }) {
  const sense = e.sense.toLowerCase() === e.update.toLowerCase() ? "" : e.sense;
  return (
    <>
      <p className="gp"><b>{e.update === "KEEP" ? `Keep “${g.kjv_form}”` : <>“{g.kjv_form}” → “{e.update}”</>}</b><JudgeSays g={g} e={e} /></p>
      {sense && <p className="ctx2">{readable(sense, g)}</p>}
      {(e.applies_when || e.not_when) && (
        <dl className="gwhen">
          {e.applies_when && <><dt>Use when</dt><dd>{readable(e.applies_when, g)}</dd></>}
          {e.not_when && <><dt>Not when</dt><dd>{readable(e.not_when, g)}</dd></>}
        </dl>
      )}
      {e.examples.map((x) => (
        <p key={x.id} className="qv">
          {api.model.byId.has(x.id)
            ? <button className="r lnk" onClick={() => api.jump(x.id)}>{x.ref.replace(/^.* (?=\d+:\d+$)/, "")}</button>
            : <button className="r lnk far" title={`Opens ${x.ref.replace(/ \d+:\d+$/, "")}`} onClick={() => api.jump(x.id)}>{x.ref}</button>}
          {x.kjv ? <Marked text={x.kjv} form={g.kjv_form} /> : ""}
        </p>
      ))}
    </>
  );
}

const VERDICTS = [["approve", "Approve"], ["narrow", "Only when…"], ["reject", "Reject"]] as const;

function EntryRuling({ g, e, d, set, api }: { g: GlossaryProposal; e: Entry; d: Draft[string] | undefined; set: (d: Draft[string]) => void; api: CardApi }) {
  const verdict = d?.verdict, when = d ? d.when : e.applies_when ?? "";
  return (
    <fieldset className="qb gentry" aria-label={`“${g.kjv_form}” as ${e.update}`}>
      <EntryHead g={g} e={e} api={api} />
      <div className="seg vseg" role="group" aria-label={`Rule on “${e.update}”`}>
        {VERDICTS.map(([v, l]) => <button key={v} type="button" aria-pressed={verdict === v} onClick={() => set({ verdict: v, when })}>{l}</button>)}
      </div>
      {verdict === "narrow" && (
        <textarea className="gnarrow" rows={2} autoFocus placeholder="Approve only when…" aria-label={`Approve “${e.update}” only when`}
          value={when} onChange={(ev) => set({ verdict: "narrow", when: ev.currentTarget.value })} />
      )}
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
      {g.existing.length > 0 && <p className="ctx2 gset">Settled: {g.existing.map((e, i) => <span key={e.id} title={e.sense}>{i ? ", " : ""}{shown(e.update, g.kjv_form)}{e.status === "ratified" ? "" : ` (${e.status})`}</span>)}</p>}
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
