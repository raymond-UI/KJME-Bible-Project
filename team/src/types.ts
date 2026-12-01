// What the Mac uploads and what the site sends back. The harness builds cards from a book's open passages and
// doubted words; the Worker only reads `spots` and passes `view` to the helper screen untouched.
import type { Value, Wording } from "./rule.js";

/** One disputed span in one verse. `key` is "verse|kjv words", the same key the viewer saves picks under. */
export interface Spot {
  key: string;
  /** The judge's answer; absent when it gave none. Never sent to helpers. */
  judge?: Wording;
  /** On a practice card: how Raymond ruled it, shown after the helper answers. */
  ruled?: Wording;
}

export interface Card {
  /** "P:<batch>" for a held passage, "W:<question id>" for a doubted word. */
  id: string;
  book: string;
  run: string;
  kind: "passage" | "word";
  /** Order within the book, so checks come up in reading order. */
  seq: number;
  /** A card Raymond already ruled, used for practice. Its answers never decide anything. */
  practice?: boolean;
  spots: Spot[];
  /** What the helper screen shows: verses, the proposed wordings, context. Opaque to the Worker. */
  view: unknown;
  /** Why Raymond ruled a practice card that way, in a line. */
  note?: string;
}

/** One helper's answer to one spot, as sent from the helper screen. */
export interface SpotAnswer { key: string; value: Value; reason?: string }

/** A decided card as the Mac pulls it, to save as rulings. */
export interface Decided {
  id: string; book: string; run: string; kind: Card["kind"];
  spots: { key: string; wording: Wording; by: string[] }[];
}
