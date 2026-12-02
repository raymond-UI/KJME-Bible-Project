// "Become a reviewer": people ask on the public site, Raymond adds them as helpers or lets them go.
// The public site (site/) writes requests through `apply`; the review site reads and settles them.
import { addHelper, type Db } from "./store";
import { Told } from "./http";

export interface Applicant { email: string; name: string; profile: string; asked_at: string }
export interface Application { name: string; email: string; profile: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Requests one address may send in a day. */
const PER_DAY = 5;
/** How long someone let go waits before they can ask again. */
const AGAIN = 30 * 24 * 60 * 60 * 1000;
const iso = (now: number) => new Date(now).toISOString();

/** Checks a request and returns it tidied, or throws a message fit to show the person. */
export function tidy(b: Partial<Record<keyof Application, unknown>>): Application {
  const name = String(b.name ?? "").trim().replace(/\s+/g, " ");
  const email = String(b.email ?? "").trim().toLowerCase();
  let profile = String(b.profile ?? "").trim();
  if (!name || name.length > 80) throw new Told("Add your name.");
  if (!EMAIL.test(email) || email.length > 254) throw new Told("That email doesn't look right.");
  if (profile && !/^https?:\/\//i.test(profile)) profile = "https://" + profile;
  let url: URL;
  try { url = new URL(profile); } catch { throw new Told("Add a link to your Facebook or LinkedIn profile."); }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".") || profile.length > 300) throw new Told("Add a link to your Facebook or LinkedIn profile.");
  return { name, email, profile: url.toString() };
}

/** A hash of the sender's address and the day: enough to limit repeats, not enough to find them. */
export async function sender(ip: string, now: number): Promise<string> {
  const data = new TextEncoder().encode(`${ip}|${iso(now).slice(0, 10)}`);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Saves a request. Asking again updates it. Someone already added is left as they are; someone let go may ask again
 * after a month, and their request waits for Raymond once more. True when the request is new to Raymond.
 */
export async function apply(db: Db, a: Application, ip: string, now: number): Promise<boolean> {
  const since = iso(now - 24 * 60 * 60 * 1000);
  const recent = await db.prepare("SELECT COUNT(*) AS n FROM applicants WHERE ip = ? AND asked_at > ?").bind(ip, since).first<{ n: number }>();
  if ((recent?.n ?? 0) >= PER_DAY) throw new Told("We've had a few requests from you today. Try again tomorrow.");
  const prior = await db.prepare("SELECT status, settled_at FROM applicants WHERE email = ?").bind(a.email).first<{ status: string; settled_at: string | null }>();
  await db.prepare(`INSERT INTO applicants (email, name, profile, ip, asked_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET name = excluded.name, profile = excluded.profile, ip = excluded.ip, asked_at = excluded.asked_at,
      status = 'waiting', settled_at = NULL
    WHERE applicants.status = 'waiting' OR (applicants.status = 'dismissed' AND applicants.settled_at < ?)`)
    .bind(a.email, a.name, a.profile, ip, iso(now), iso(now - AGAIN)).run();
  return !prior || (prior.status === "dismissed" && (prior.settled_at ?? "") < iso(now - AGAIN));
}

export const applicants = async (db: Db): Promise<Applicant[]> =>
  (await db.prepare("SELECT email, name, profile, asked_at FROM applicants WHERE status = 'waiting' ORDER BY asked_at").all<Applicant>()).results;

/** Adds a waiting applicant as a helper, under their first name. */
export async function accept(db: Db, email: string, now: number): Promise<{ name: string }> {
  const a = await db.prepare("SELECT name FROM applicants WHERE email = ? AND status = 'waiting'").bind(email.toLowerCase()).first<{ name: string }>();
  if (!a) throw new Told("That request is gone. Reload the page.");
  const h = await addHelper(db, a.name, email, now);
  await settle(db, email, "added", now);
  return { name: h.name };
}

export const settle = (db: Db, email: string, status: "added" | "dismissed", now: number) =>
  db.prepare("UPDATE applicants SET status = ?, settled_at = ? WHERE email = ? AND status = 'waiting'").bind(status, iso(now), email.toLowerCase()).run();
