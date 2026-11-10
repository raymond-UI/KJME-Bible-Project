// Rule codes in model-written text (R4, P1, G1) become small links that explain the rule on hover, focus or tap.
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from "react";
import type { Rule } from "../types";
import { ruleParts } from "../model";

export const RulesContext = createContext<Record<string, Rule>>({});

const W = 280, GAP = 6, EDGE = 8;

/** Where the popover sits: below the code, or above it when the code is low on the screen; kept on screen. */
function placeAt(r: DOMRect): CSSProperties {
  const left = Math.min(Math.max(EDGE, r.left), window.innerWidth - W - EDGE);
  return r.bottom + 160 < window.innerHeight ? { left, top: r.bottom + GAP } : { left, bottom: window.innerHeight - r.top + GAP };
}

function RuleRef({ code, rule }: { code: string; rule: Rule }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<CSSProperties | null>(null);
  const show = () => ref.current && setAt(placeAt(ref.current.getBoundingClientRect()));
  const hide = () => setAt(null);
  useEffect(() => {
    if (!at) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("scroll", hide, true); window.removeEventListener("keydown", key); };
  }, [at]);
  const id = `rule-${code}`;
  return (
    <>
      <button ref={ref} type="button" className="rule" aria-describedby={at ? id : undefined}
        onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (at) hide(); else show(); }}>{code}</button>
      {at && (
        <span role="tooltip" id={id} className="rulepop" style={{ ...at, width: W }}>
          <b>{code} · {rule.title}</b>{rule.text}
        </span>
      )}
    </>
  );
}

/** Text with each rule code it cites explained on demand. */
export function Prose({ text }: { text: string }) {
  const rules = useContext(RulesContext);
  return <>{ruleParts(text, rules).map((p, i) => (p.rule ? <RuleRef key={i} code={p.rule} rule={rules[p.rule]!} /> : p.text))}</>;
}
