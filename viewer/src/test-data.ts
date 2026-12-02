// Jude as the tests need it: every escalated passage still open, whatever has been decided in the run since export.
// Fixed copies of runs main-jud and pilot-php-001 (fixtures/), so exporting a new run to public/data does not change what the tests see.
import jud from "./fixtures/JUD.main-jud.json";
import type { ViewerData } from "./types";

export function openJude(): ViewerData {
  const d = structuredClone(jud) as unknown as ViewerData;
  for (const x of d.decisions) {
    Object.assign(x, { status: "open", resolved_by: null, resolution: null });
    for (const q of x.questions) q.chosen = -1;
  }
  return d;
}
