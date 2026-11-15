// A doubted word, one card for every verse it is in: keep it, change it everywhere, or answer verse by verse
// when a verse uses it in another sense. The answer is ruled once, so the word is not asked about again.
import { useState } from "react";
import type { WordQuestion, WordVerse } from "../types";
import { changeAll, keepAll, verseKey, wordAnswers, wordLine, wordParts, type WordPicks } from "../words";
import type { WordItem } from "../model";
import { CallCard, type CardApi } from "./Cards";
import { JudgeNote } from "./Judge";
import { judgeWordPicks } from "../judged";

type Way = "keep" | "change" | "verse" | null;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function VerseRow({ v, pick, api }: { v: WordVerse; pick: string | null | undefined; api: CardApi }) {
  const [a, w, b] = wordParts(v, pick);
  return <p className="qv"><button className="r lnk" onClick={() => api.jump(v.verse)}>{v.ref.replace(/^.* /, "")}</button>{a}<mark>{w}</mark>{b}</p>;
}

/** One verse answered on its own: keep the word, or other wording. */
function VerseAnswer({ v, pick, set, api }: { v: WordVerse; pick: string | null | undefined; set: (p: string | null) => void; api: CardApi }) {
  const name = `wv-${verseKey(v)}`;
  return (
    <fieldset className="qb" aria-label={`“${v.kjv}” in ${v.ref}`}>
      <VerseRow v={v} pick={pick} api={api} />
      <div className="rows">
        <label className={`row${pick === null ? " on" : ""}`}><input type="radio" name={name} checked={pick === null} onChange={() => set(null)} /><span className="w">Keep “{v.kjv}”</span></label>
        <label className={`row${typeof pick === "string" ? " on" : ""}`}>
          <input type="radio" name={name} checked={typeof pick === "string"} onChange={() => set("")} />
          <input className="otherw" type="text" placeholder="Other wording" aria-label={`Other wording for “${v.kjv}” in ${v.ref}`}
            value={typeof pick === "string" ? pick : ""} onFocus={() => { if (typeof pick !== "string") set(""); }} onChange={(e) => set(e.currentTarget.value)} />
        </label>
      </div>
    </fieldset>
  );
}

/** Keep everywhere, or change everywhere with one wording per form ("ass", "asses"). */
function Everywhere({ w, way, setWay, byForm, setForm }: { w: WordQuestion; way: Way; setWay: (x: Way) => void; byForm: Record<string, string>; setForm: (f: string, t: string) => void }) {
  const name = `w-${w.id}`;
  return (
    <div className="rows">
      <label className={`row${way === "keep" ? " on" : ""}`}><input type="radio" name={name} checked={way === "keep"} onChange={() => setWay("keep")} /><span className="w">Keep “{w.forms.join("”, “")}” everywhere</span></label>
      <div className={`row${way === "change" ? " on" : ""}`}>
        <input type="radio" name={name} checked={way === "change"} onChange={() => setWay("change")} aria-label="Change it everywhere" />
        <span className="forms">
          {w.forms.map((f) => (
            <input key={f} className="otherw" type="text" placeholder={`“${f}” becomes`} aria-label={`New wording for “${f}” everywhere`}
              value={byForm[f] ?? ""} onFocus={() => setWay("change")} onChange={(e) => setForm(f, e.currentTarget.value)} />
          ))}
        </span>
      </div>
      <label className={`row${way === "verse" ? " on" : ""}`}><input type="radio" name={name} checked={way === "verse"} onChange={() => setWay("verse")} /><span className="w">Answer verse by verse</span></label>
    </div>
  );
}

function WordSave({ w, list, api }: { w: WordQuestion; list: ReturnType<typeof wordAnswers>; api: CardApi }) {
  const key = `w|${w.id}`, busy = api.saving === key, err = api.saveErrors[key], done = api.savedOnly[key];
  if (done) return <p className="err" role="status">{done}</p>;
  const go = () => {
    if (!list) return;
    if (api.live) api.save(key, list, { batch: w.verses[0]!.batch, question: w.id });
    else api.copy(wordLine(w, list));
  };
  return (
    <>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="acts"><button className="act sv" disabled={!list || busy} onClick={go}>{busy ? "Saving…" : api.live ? "Save answer" : "Copy answer"}</button></div>
    </>
  );
}

function OpenWord({ w, api }: { w: WordQuestion; api: CardApi }) {
  const [way, setWay] = useState<Way>(null);
  const [byForm, setByForm] = useState<Record<string, string>>({});
  const [perVerse, setPerVerse] = useState<WordPicks>({});
  const picks: WordPicks = way === "keep" ? keepAll(w) : way === "change" ? changeAll(w, byForm) : way === "verse" ? perVerse : {};
  return (
    <>
      <p className="ctx2">{w.verses[0]!.question}</p>
      <JudgeNote c={{ key: `w|${w.id}`, w }} use={() => {
        const p = judgeWordPicks(w);
        if (w.verses.every((v) => p[verseKey(v)] === null)) setWay("keep");
        else { setPerVerse(p); setWay("verse"); }
      }} />
      <Everywhere w={w} way={way} setWay={setWay} byForm={byForm} setForm={(f, t) => setByForm({ ...byForm, [f]: t })} />
      {way === "verse"
        ? w.verses.map((v) => <VerseAnswer key={verseKey(v)} v={v} pick={perVerse[verseKey(v)]} set={(p) => setPerVerse({ ...perVerse, [verseKey(v)]: p })} api={api} />)
        : w.verses.map((v) => <VerseRow key={verseKey(v)} v={v} pick={picks[verseKey(v)]} api={api} />)}
      <WordSave w={w} list={wordAnswers(w, picks)} api={api} />
    </>
  );
}

/** An answered word: each verse as it now reads, the new wording marked. */
function AnsweredWord({ w, api }: { w: WordQuestion; api: CardApi }) {
  return (
    <>
      {w.verses.map((v) => <VerseRow key={verseKey(v)} v={v} pick={undefined} api={api} />)}
      <p className="done-l">Answered</p>
    </>
  );
}

export function WordCard({ x, api }: { x: WordItem; api: CardApi }) {
  const w = x.w, done = w.status === "resolved";
  return (
    <CallCard k={x.key} done={done} api={api} sum={<b>“{w.forms.join("”, “")}”</b>} where={plural(w.verses.length, "verse")}>
      {() => <div className="cb">{done ? <AnsweredWord w={w} api={api} /> : <OpenWord w={w} api={api} />}</div>}
    </CallCard>
  );
}
