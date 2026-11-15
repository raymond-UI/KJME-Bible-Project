// A KJV form the book renders more than one way, one card per form: the person says how it should read in each
// verse shown, and the harness rewrites the verses that read otherwise. The judge's wordings fill the card only
// when the person uses them.
import { useState } from "react";
import { judgeDrift } from "../judged";
import type { DriftItem } from "../model";
import type { DriftAnswer, DriftGroup } from "../types";
import { CallCard, type CardApi } from "./Cards";
import { JudgeNote } from "./Judge";

type Verse = DriftGroup["verses"][number];
type Draft = Record<string, string>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const short = (ref: string) => ref.replace(/^.* /, "");

/** The answers a draft sends, or null while a verse's wording is blank. The KJV form itself means keep it. */
export function draftDrift(f: DriftGroup, draft: Draft): DriftAnswer[] | null {
  const out = f.verses.map((v) => {
    const w = (draft[v.id] ?? v.parts[1]).trim();
    return w ? { verse_id: v.id, wording: same(w, f.kjv_form) ? null : w } : null;
  });
  return out.every(Boolean) ? (out as DriftAnswer[]) : null;
}

/** The ways the form reads now, most common first. */
export function readings(f: DriftGroup): string[] {
  const n = new Map<string, number>();
  for (const v of f.verses) n.set(v.parts[1].toLowerCase(), (n.get(v.parts[1].toLowerCase()) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([w]) => w);
}

function DriftVerse({ f, v, wording, set, api }: { f: DriftGroup; v: Verse; wording: string; set: (w: string) => void; api: CardApi }) {
  const [a, , b] = v.parts, patch = f.patched[v.id];
  return (
    <div className="qb">
      <p className="qv"><button className="r lnk" onClick={() => api.jump(v.id)}>{short(v.ref)}</button>{a}<mark>{wording || "…"}</mark>{b}</p>
      {patch !== undefined && <p className="ctx2">The consistency pass would make this {patch === null ? `“${f.kjv_form}”` : `“${patch}”`}.</p>}
      <input className="otherw" type="text" placeholder={f.kjv_form} aria-label={`“${f.kjv_form}” in ${v.ref}`} value={wording} onChange={(e) => set(e.currentTarget.value)} />
    </div>
  );
}

function DriftSave({ k, f, list, api }: { k: string; f: DriftGroup; list: DriftAnswer[] | null; api: CardApi }) {
  const busy = api.saving === k, err = api.saveErrors[k], done = api.savedOnly[k];
  if (done) return <p className="err" role="status">{done}</p>;
  const go = () => {
    if (!list) return;
    if (api.live) void api.drift(k, f.id, list);
    else api.copy(`bun src/cli.ts drift-rule --run ${api.data.run.id} --group '${f.id}' --answers '${JSON.stringify(list)}'`);
  };
  return (
    <>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="acts"><button className="act sv" disabled={!list || busy} onClick={go}>{busy ? "Saving…" : api.live ? "Save wordings" : "Copy command"}</button></div>
    </>
  );
}

function OpenDrift({ x, api }: { x: DriftItem; api: CardApi }) {
  const f = x.f, [draft, setDraft] = useState<Draft>({});
  const use = () => setDraft(Object.fromEntries((judgeDrift(f) ?? []).map((a) => [a.verse_id, a.wording ?? f.kjv_form])));
  return (
    <>
      <JudgeNote c={x} use={use} />
      {f.verses.map((v) => <DriftVerse key={v.id} f={f} v={v} wording={draft[v.id] ?? v.parts[1]} set={(w) => setDraft({ ...draft, [v.id]: w })} api={api} />)}
      <DriftSave k={x.key} f={f} list={draftDrift(f, draft)} api={api} />
    </>
  );
}

function RuledDrift({ f, api }: { f: DriftGroup; api: CardApi }) {
  return (
    <>
      {f.verses.map((v) => <p key={v.id} className="qv"><button className="r lnk" onClick={() => api.jump(v.id)}>{short(v.ref)}</button>{v.parts[0]}<mark>{v.parts[1]}</mark>{v.parts[2]}</p>)}
    </>
  );
}

export function DriftCard({ x, api }: { x: DriftItem; api: CardApi }) {
  const f = x.f, done = f.status === "resolved";
  return (
    <CallCard k={x.key} done={done} api={api} sum={<b>“{f.kjv_form}” → {readings(f).map((w) => `“${w}”`).join(", ")}</b>} where={`${f.verses.length} of ${f.total} verses`}>
      {() => <div className="cb">{done ? <RuledDrift f={f} api={api} /> : <OpenDrift x={x} api={api} />}</div>}
    </CallCard>
  );
}
