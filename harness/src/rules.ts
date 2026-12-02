// The project's rule codes (R4, P1, G1, S2) with a short plain definition each, read from the rule documents,
// so the viewer can explain a code wherever a model cites one.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Rule { title: string; text: string }
export type RuleBook = Record<string, Rule>;

const MAX = 320;
/** Markdown made plain: no emphasis, code ticks or links. */
const plain = (s: string) => s.replace(/\*\*|__|`/g, "").replace(/\*([^*]+)\*/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();
const clip = (s: string) => (s.length > MAX ? s.slice(0, s.lastIndexOf(" ", MAX)) + "…" : s);

/** The first block under a heading worth reading: a paragraph or a list, skipping "See …" pointers and code. */
function firstBlock(body: string): string {
  const blocks = body.split(/\n\s*\n/).map((b) => b.trim()).filter((b) => b && !b.startsWith("```") && !/^See\b/.test(b) && !b.startsWith("|"));
  const b = blocks[0] ?? "";
  return b.split("\n").map((l) => plain(l.replace(/^\s*[-*]\s+/, ""))).join(" ");
}

/** "## R4. Shifted meaning (P1)" sections: code, title, first block. */
export function headedRules(md: string, prefix: string): RuleBook {
  const out: RuleBook = {};
  const parts = md.split(new RegExp(`^## (${prefix}\\d+)\\. `, "m"));
  for (let i = 1; i < parts.length; i += 2) {
    const [head = "", ...rest] = parts[i + 1]!.split("\n");
    const title = plain(head.replace(/\s*\(.*$/, "").replace(/\.\s.*$/, ""));
    out[parts[i]!] = { title, text: clip(firstBlock(rest.join("\n").split(/^## /m)[0]!)) };
  }
  return out;
}

/** Table rows that start with a code: "| P1 | **Meaning never changes.** …" or "| **G1** Meaning | Passes when … |". */
export function tableRules(md: string, prefix: string): RuleBook {
  const out: RuleBook = {};
  for (const line of md.split("\n")) {
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    const m = cells[0]?.match(new RegExp(`^(?:\\*\\*)?(${prefix}\\d+)(?:\\*\\*)?\\s*(.*)$`));
    if (!m) continue;
    const rest = cells.slice(1).filter((c) => !/^[\d.]+$/.test(c));
    const bold = rest[0]?.match(/^\*\*(.+?)\*\*\s*(.*)$/);
    const title = plain(m[2] || bold?.[1] || "").replace(/\.$/, "");
    const text = plain(bold ? bold[2]! : rest[0] ?? "");
    out[m[1]!] = { title, text: clip(text) };
  }
  return out;
}

const read = (root: string, file: string) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "");

/** Every rule code the documents define. */
export function ruleBook(root: string): RuleBook {
  return {
    ...tableRules(read(root, "SYSTEM.md"), "P"),
    ...headedRules(read(root, "rules/update-rules.md"), "R"),
    ...tableRules(read(root, "rules/rubric.md"), "[GS]"),
  };
}
