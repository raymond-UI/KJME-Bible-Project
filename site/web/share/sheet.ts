// The share step: the picture as it will look, its choices, and the phone's own share menu.
import "./share.css";
import { esc } from "../model";
import { draw, type Picture, type Shape } from "./picture";

/** One thing to share: its picture, and the message that goes with it in a chat. */
export interface Share { label: string; picture: Picture; message: string }
/** The words a share is about, with the pictures on offer for them. */
export interface Subject { words: string; shares: Share[] }

/** The mark on every Share button. */
export const SHARE_ICON = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10V2M5 4.5 8 1.8l3 2.7M3 8v5.2h10V8"/></svg>`;

const SHAPES: [Shape, string][] = [["story", "Story"], ["post", "Post"]];

const seg = (name: string, labels: string[], on: number, cls = "sh-seg") =>
  labels.length < 2 ? "" : `<div class="${cls}" data-seg="${name}">${labels.map((l, i) => `<button type="button" data-i="${i}" aria-pressed="${i === on}">${esc(l)}</button>`).join("")}</div>`;

const canShare = (file: File): boolean => { try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; } };

/** A story is the picture alone; a post carries the message and its link too, for a chat. */
const payload = (file: File, message: string, shape: Shape): ShareData =>
  shape === "story" ? { files: [file] } : { files: [file], text: message };

function save(file: File): void {
  const a = document.createElement("a"), url = URL.createObjectURL(file);
  a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const blobOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("no picture"))), "image/png"));

/** Opens the share step. `title` is the verse; more than one subject lets them choose which words. */
export function openShare(title: string, subjects: Subject[]): void {
  const at = { subject: 0, kind: 0, shape: 0 };
  const dialog = document.createElement("dialog");
  dialog.className = "sh-box"; dialog.setAttribute("aria-labelledby", "shTitle");
  let file: File | undefined, turn = 0;

  const share = () => { const s = subjects[at.subject]!.shares; return s[at.kind] ?? s[0]!; };
  const shape = () => SHAPES[at.shape]![0];
  const say = (text: string) => { dialog.querySelector(".sh-say")!.textContent = text; };

  function choices(): void {
    const s = subjects[at.subject]!;
    if (!s.shares[at.kind]) at.kind = 0;
    dialog.querySelector(".sh-choices")!.innerHTML = seg("subject", subjects.map((x) => x.words), at.subject, "sh-words") + seg("kind", s.shares.map((x) => x.label), at.kind) + seg("shape", SHAPES.map((x) => x[1]), at.shape);
  }

  /** Draws the picture and gets its file ready, since a phone only opens its share menu straight from a tap. */
  async function paint(): Promise<void> {
    const mine = ++turn, canvas = dialog.querySelector("canvas")!, s = share();
    file = undefined; say("");
    draw(canvas, s.picture, shape());
    canvas.setAttribute("aria-label", s.message);
    const blob = await blobOf(canvas).catch(() => undefined);
    if (mine !== turn) return;
    if (!blob) { say("The picture couldn't be made on this browser."); return; }
    file = new File([blob], `kjme-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`, { type: "image/png" });
    buttons();
  }

  function buttons(): void {
    const can = !!file && canShare(file);
    dialog.querySelector(".sh-go")!.innerHTML = can
      ? `<button type="button" class="sh-quiet" data-do="save">Save</button><button type="button" class="sh-main" data-do="share">Share</button>`
      : `<button type="button" class="sh-quiet" data-do="copy">Copy message</button><button type="button" class="sh-main" data-do="save">Save picture</button>`;
  }

  const DO: Record<string, () => void> = {
    close: () => dialog.close(),
    save: () => { if (file) save(file); },
    copy: () => void navigator.clipboard.writeText(share().message).then(() => say("Message copied."), () => say("This browser didn't allow copying.")),
    share: () => {
      if (file) navigator.share(payload(file, share().message, shape())).catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) say("The share menu didn't open. Save the picture and post it from your photos.");
      });
    },
  };

  dialog.innerHTML = `<div class="sh-top"><h2 id="shTitle">Share ${esc(title)}</h2><button type="button" class="sh-x" data-do="close" aria-label="Close"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8"/></svg></button></div>
    <div class="sh-view"><canvas role="img"></canvas></div><div class="sh-choices"></div><p class="sh-say" role="status"></p><div class="sh-go"></div>`;
  dialog.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, b = t.closest<HTMLElement>("[data-do]"), o = t.closest<HTMLElement>("[data-i]");
    if (t === dialog) dialog.close();
    if (b) DO[b.dataset.do!]!();
    if (!o) return;
    const name = o.parentElement!.dataset.seg as keyof typeof at;
    at[name] = Number(o.dataset.i);
    choices(); void paint();
    dialog.querySelector<HTMLElement>(`[data-seg="${name}"] [aria-pressed=true]`)?.focus();
  });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  choices(); buttons(); dialog.showModal(); void paint();
}
