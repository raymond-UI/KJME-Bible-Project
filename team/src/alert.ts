// Emails Raymond when something waits on him: someone asking on kjmebible.com to join the review team. Sent through
// Cloudflare Email Routing, which only delivers to verified addresses; the address is a secret, never in the repo.

/** The Workers send_email binding. */
export interface Mailer { send(message: unknown): Promise<void> }
export interface AlertEnv {
  ALERT?: Mailer;
  /** Raymond's verified address; secret. */
  ALERT_TO?: string;
}

const FROM = "alerts@kjmebible.com";
export const TEAM_PAGE = "https://review.kjmebible.com/#/team";

/** Makes the message object the binding takes. Tests pass their own; the Worker loads Cloudflare's. */
export type Make = (from: string, to: string, raw: string) => Promise<unknown>;
// Named in a variable so the bundler and tests leave the Workers-only module alone.
const EMAIL_MODULE = "cloudflare:email";
/** Swapped out by tests, which run outside Workers. */
export const mail: { make: Make } = { make: async (from, to, raw) => new (((await import(EMAIL_MODULE)) as { EmailMessage: new (...a: string[]) => unknown }).EmailMessage)(from, to, raw) };

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

/** A plain-text email. The subject is encoded, so a name with accents or a stray line break can't break the headers. */
export function mime(to: string, subject: string, text: string, now: number, id: string): string {
  return [
    `From: KJME <${FROM}>`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${b64(subject.replace(/[\r\n]+/g, " "))}?=`,
    `Date: ${new Date(now).toUTCString()}`,
    `Message-ID: <${id}@kjmebible.com>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(text).replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");
}

/** Sends Raymond an email, if alerts are set up. A failure is logged, never passed on: the request it rides on still succeeds. */
export async function alert(env: AlertEnv, subject: string, text: string, now = Date.now()): Promise<boolean> {
  if (!env.ALERT || !env.ALERT_TO) return false;
  try {
    await env.ALERT.send(await mail.make(FROM, env.ALERT_TO, mime(env.ALERT_TO, subject, text, now, crypto.randomUUID())));
    return true;
  } catch (e) {
    console.error("alert", e);
    return false;
  }
}
