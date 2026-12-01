// Your work on a run (checks, flags, notes, picks, calibration) kept on the server too, so a phone and the Mac share it.
// Each device sends what it changed, a field at a time, and takes the server's copy when it opens or comes back.

/** One change: a field of a stored value set or dropped, or the whole value when `field` is absent. */
export interface Op { key: string; field?: string; value?: unknown; del?: boolean }
export type State = Record<string, unknown>;

/** The stored values that belong to the work, not to this screen: shared across devices. */
export const synced = (k: string) => /^(review|ruleSeeded|answers|calib):/.test(k);

const isMap = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The changes from `before` to `after`: field by field when both are maps, so two devices' marks don't overwrite each other. */
export function diffOps(key: string, before: unknown, after: unknown): Op[] {
  if (!isMap(before) || !isMap(after)) return same(before, after) ? [] : [{ key, value: after }];
  const ops: Op[] = [];
  for (const f of Object.keys(after)) if (!same(before[f], after[f])) ops.push({ key, field: f, value: after[f] });
  for (const f of Object.keys(before)) if (!(f in after)) ops.push({ key, field: f, del: true });
  return ops;
}

/** The state with these changes made, in order. */
export function applyOps(state: State, ops: Op[]): State {
  const out = { ...state };
  for (const o of ops) {
    if (o.field === undefined) { out[o.key] = o.value; continue; }
    const m = { ...(isMap(out[o.key]) ? (out[o.key] as Record<string, unknown>) : {}) };
    if (o.del) delete m[o.field]; else m[o.field] = o.value;
    out[o.key] = m;
  }
  return out;
}

export const validOps = (b: any): b is { ops: Op[] } =>
  isMap(b) && Array.isArray(b.ops) && b.ops.every((o: any) => isMap(o) && typeof o.key === "string" && synced(o.key) && (o.field === undefined || typeof o.field === "string"));
