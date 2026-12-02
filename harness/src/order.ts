// Word order around "ye" and "thou" (R5). The KJV puts the subject after a full verb in questions and commands:
// "why call ye me", "remember ye the words", "return thou". Swapping the pronoun alone leaves "call you me", so code
// finds these, the translators reorder them, and C12 fails any that survive into the text.
import type { Token } from "./text.js";

/** Subject forms only: "thee" and "you" are objects in the KJV, and "I tell you" is already modern. */
const SUBJECT = new Set(["ye", "thou"]);
/** Words that can stand before a subject pronoun without being its verb. */
const NOT_A_VERB = new Set(("and but for that if when as which who whom whose what how why where whither whence because lest though " +
  "although unless until till than so then now yet neither nor or o oh all both even also therefore wherefore whereas since ere " +
  "before after while whiles whosoever whatsoever wherein whereby wherewith whereunto lo behold yea nay verily not only surely " +
  "nevertheless ever once seeing this these those them thus here there still truly again except soever past").split(" "));
/** A word after one of these is a noun ("whose wings thou art come", "the merciful thou wilt"), not a verb. */
const BEFORE_A_NOUN = new Set(("the a an my thy thine his her its our your their whose what this that these those every each no " +
  "in with by of to unto from upon on at for into through").split(" "));
/** "will ye go", "art thou he", "have ye not read": an inverted auxiliary is still normal English in a question. */
const AUXILIARY = new Set(("am art is are was were wast been have hast hath has had hadst do dost doth does did didst shall shalt " +
  "will wilt would wouldest should shouldest can canst could couldest may mayest might mightest must").split(" "));

export type InversionKind = "question" | "command" | "wish";
export interface Inversion { verb: number; pronoun: number; kind: InversionKind }

/** A question if the clause the pronoun sits in ends with "?". KJV colons and semicolons end clauses. */
function inQuestion(tokens: Token[], from: number): boolean {
  const end = tokens.slice(from).find((t) => /[.?!:;]/.test(t.text));
  return end?.text === "?";
}

/** "thou art", "thou wilt", "ye shall", "thou buyest": the pronoun is already before its verb. */
const verbFollows = (next: Token | undefined) => !!next?.word && (AUXILIARY.has(next.norm) || /(est|edst)$/.test(next.norm));

/** "Blessed be thou": a wish, not a command; the pronoun stays ("Blessed are you", "May you be blessed"). */
const isWish = (tokens: Token[], verb: number) => tokens[verb]!.norm === "be" && !!tokens[verb - 1]?.word && !NOT_A_VERB.has(tokens[verb - 1]!.norm);

function kindOf(tokens: Token[], verb: number, pronoun: number): InversionKind {
  if (isWish(tokens, verb)) return "wish";
  return inQuestion(tokens, pronoun) ? "question" : "command";
}

/** Whether the word before a subject pronoun is its verb, inverted. */
function invertedVerb(tokens: Token[], i: number): boolean {
  const v = tokens[i - 1], before = tokens[i - 2];
  if (!v?.word || NOT_A_VERB.has(v.norm) || AUXILIARY.has(v.norm) || isName(tokens, i - 1)) return false;
  return !(before?.word && BEFORE_A_NOUN.has(before.norm)) && !verbFollows(tokens[i + 1]);
}

/** Words that open quoted speech, which the KJV starts with a capital after a comma: "Saying, Say ye". */
const SPEECH = new Set("saying said saith say says spake answered answering cried crying asked commanded wrote written".split(" "));
/** A capitalised word in mid-sentence is a name ("O LORD thou"), not a verb, unless it opens quoted speech. */
const isName = (tokens: Token[], i: number) => i > 0 && /^[A-Z]/.test(tokens[i]!.text) && !/[.?!:;]/.test(tokens[i - 1]!.text) &&
  !(tokens[i - 1]!.text === "," && SPEECH.has(tokens[i - 2]?.norm ?? ""));

/** Each subject pronoun that follows its full verb directly: "call ye", "remember ye", "goest thou". */
export function inversions(tokens: Token[]): Inversion[] {
  const out: Inversion[] = [];
  tokens.forEach((t, i) => { if (SUBJECT.has(t.norm) && invertedVerb(tokens, i)) out.push({ verb: i - 1, pronoun: i, kind: kindOf(tokens, i - 1, i) }); });
  return out;
}

export const ORDER_NOTE: Record<InversionKind, string> = {
  question: "Inverted question: use do-support and keep the pronoun ('why call ye me' -> 'why do you call me'; 'knowest thou' -> 'do you know'). Keep the tense.",
  command: "Command with its subject after the verb: drop the pronoun ('remember ye the words' -> 'remember the words'; its number mark moves to the verb), or put it first when set off ('But you, beloved, remember').",
  wish: "A wish or blessing: keep the pronoun and use modern order ('Blessed be thou of the LORD' -> 'May you be blessed by the LORD' or 'Blessed are you by the LORD'). Keep the mood: a wish stays a wish.",
};

/** C12: inversions that survive into the update, the verb still directly before its "you". */
export function invertedLeft(inv: { verb: number; pronoun: number }[], aToB: number[], U: Token[]): string[] {
  return inv.filter((x) => aToB[x.verb]! >= 0 && aToB[x.pronoun] === aToB[x.verb]! + 1).map((x) => `${U[aToB[x.verb]!]!.text} ${U[aToB[x.pronoun]!]!.text}`);
}

/** Pair one changed stretch's KJV pronouns with the "you"s in its update. A command may drop its own subject
 * ("remember ye" -> "remember"); any other change in count is a failure (null). */
export function pairPronouns<P extends { i: number }>(ps: P[], ys: number[], commands: Set<number>): { pairs: [P, number][]; dropped: P[] } | null {
  const extra = ps.length - ys.length;
  const droppable = ps.filter((p) => commands.has(p.i));
  if (extra < 0 || extra > droppable.length) return null;
  const dropped = droppable.slice(0, extra);
  const kept = ps.filter((p) => !dropped.includes(p));
  return { pairs: kept.map((p, k) => [p, ys[k]!]), dropped };
}

// ---------- perfects formed with "be" (R5) ----------
// The KJV forms the perfect of motion verbs with "be": "the hand of the LORD is gone out", "certain men crept in" after
// "there are", "when they were come". Modern English uses "have": "has gone out", "had come".

const BE = new Set(["is", "are", "was", "were", "art", "wast"]);
/** Intransitive verbs of motion and change. Left out: "returned" and "passed" ("was returned to him" is a passive), "grown" ("till they were grown" means adult). */
const MOTION = new Set("come gone crept risen fallen departed entered arrived become waxed ascended descended fled".split(" "));
/** "my strength is gone" is still modern; "is gone out", "is gone back" are not. */
const DIRECTION = new Set("out back up down in into forth away over aside astray to unto from through before after".split(" "));
/** Words that may stand between "be" and its participle: "is now come", "were all gone", "is he come". */
const BETWEEN = new Set("not now already also all both even yet ye thou he she it they we i".split(" "));

export interface BePerfect { be: number; participle: number }

/** "gone" counts only before a direction: "is gone out", not "my strength is gone". */
const completes = (tokens: Token[], p: number) => tokens[p]!.norm !== "gone" || DIRECTION.has(tokens[p + 1]?.norm ?? "");

/** The motion participle completing a "be" perfect at b, or -1. After "there", any words may come between. */
function participleOf(tokens: Token[], b: number): number {
  const there = tokens[b - 1]?.norm === "there";
  const between = (w: string) => there || BETWEEN.has(w);
  const words = tokens.slice(b + 1, b + (there ? 5 : 3));
  const k = words.findIndex((w) => !w.word || MOTION.has(w.norm) || !between(w.norm));
  const p = b + 1 + k;
  return k >= 0 && MOTION.has(tokens[p]!.norm) && completes(tokens, p) ? p : -1;
}

/** Each "be" + motion participle used as a perfect. After "there", the subject may come between: "there are certain men crept in". */
export function bePerfects(tokens: Token[]): BePerfect[] {
  return tokens.flatMap((t, be) => {
    const participle = BE.has(t.norm) ? participleOf(tokens, be) : -1;
    return participle < 0 ? [] : [{ be, participle }];
  });
}

export const PERFECT_NOTE = "Perfect formed with 'be': use 'have' and keep the tense ('is gone out' -> 'has gone out'; 'were come' -> 'had come'; 'there are certain men crept in' -> 'certain men have crept in').";

/** C13: "be" perfects that survive into the update, "be" and its participle both kept. */
export function bePerfectLeft(found: BePerfect[], aToB: number[], M: Token[], U: Token[]): string[] {
  return found.filter((x) => aToB[x.be]! >= 0 && aToB[x.participle]! >= 0 && U[aToB[x.be]!]!.norm === M[x.be]!.norm)
    .map((x) => M.slice(x.be, x.participle + 1).map((t) => t.text).join(" "));
}
