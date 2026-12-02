// Turns a change's recorded reason into one for readers: no rule numbers, no glossary ids.
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const MECHANICAL: Record<string, (from: string, to: string) => string> = {
  pronoun_pl: (f, t) => `'${cap(f)}' meant more than one person. It becomes '${t}', marked pl.`,
  pronoun_sg: (f, t) => `'${cap(f)}' meant one person. It becomes '${t}', marked sg.`,
  verb_form: (f, t) => `An old verb form: '${f}' is now '${t}'.`,
};

export function readerReason(reason: string, category: string, from: string, to: string): string {
  const mech = MECHANICAL[category];
  if (/^Mechanical update/i.test(reason) && mech) return mech(from, to);
  let r = reason
    .replace(/^\s*R\d+(\s+and\s+(the\s+)?glossary(\s+entry)?\s+g-[a-z0-9-]+)?\s*[:,.-]?\s*/i, "")
    .replace(/\s*\((R\d+(,\s*R\d+)*|the glossary)\)/g, "")
    .replace(/\b(ratified\s+)?glossary(\s+entry)?\s+g-[a-z0-9-]+/gi, "the glossary")
    .replace(/\bper\s+R\d+\b/gi, "")
    .replace(/\bR\d+\b/g, "the rules")
    .replace(/\s*\((P\d+|ratified)\)/g, "")
    .replace(/\b(ratified\s+)?glossary\s+entry\b/gi, "glossary")
    .replace(/\bthe rules requires\b/g, "the rules require")
    .replace(/\bthe the\b/gi, "the")
    .replace(/,\s*\./g, ".")
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  r = r.replace(/^the glossary/, "The glossary");
  return cap(r);
}
