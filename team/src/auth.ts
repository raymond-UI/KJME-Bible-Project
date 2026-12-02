// Who is asking. Cloudflare Access signs everyone in (an emailed one-time code for people, a service token for the
// Mac) and passes a signed token; the Worker checks the signature itself rather than trusting a header, then looks
// the email up in the helpers table. Access lets any email ask for a code; only helpers get past this.

export interface AuthEnv {
  /** The Access team name: <team>.cloudflareaccess.com. */
  ACCESS_TEAM?: string;
  /** The Access application's audience tag. */
  ACCESS_AUD?: string;
  /** Raymond's email; secret, never in the repo. */
  OWNER_EMAIL?: string;
  OWNER_NAME?: string;
  /** The service token client id the Mac's sync job signs in with. */
  MACHINE_CLIENT_ID?: string;
  /** Local development only: act as this email, on localhost, when Access isn't configured. */
  DEV_EMAIL?: string;
}

export interface Claims { email?: string; common_name?: string; aud: string | string[]; exp: number; iss: string }

type Jwk = JsonWebKey & { kid: string };
let certs: { team: string; at: number; keys: Jwk[] } | null = null;

/** Access's signing keys, kept an hour; `fresh` refetches them if they are over a minute old (a key just rotated). */
async function keysFor(team: string, now: number, fetcher: typeof fetch, fresh = false): Promise<Jwk[]> {
  if (certs && certs.team === team && now - certs.at < (fresh ? 60_000 : 3600_000)) return certs.keys;
  const r = await fetcher(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`Access certs: ${r.status}`);
  certs = { team, at: now, keys: ((await r.json()) as { keys: Jwk[] }).keys };
  return certs.keys;
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const text = (s: string) => new TextDecoder().decode(b64url(s));

/** The token's claims if Access signed it for this application and it hasn't expired, else null. */
export async function verify(token: string, team: string, aud: string, now: number, fetcher: typeof fetch = fetch): Promise<Claims | null> {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  try {
    const head = JSON.parse(text(h)) as { alg: string; kid: string };
    if (head.alg !== "RS256") return null;
    const find = async (fresh: boolean) => (await keysFor(team, now, fetcher, fresh)).find((k) => k.kid === head.kid);
    const jwk = (await find(false)) ?? (await find(true));
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`)))) return null;
    const c = JSON.parse(text(p)) as Claims;
    const auds = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (!auds.includes(aud) || c.exp * 1000 <= now || c.iss !== `https://${team}.cloudflareaccess.com`) return null;
    return c;
  } catch { return null; }
}

/** For tests: forget the cached certs. */
export const resetCerts = () => { certs = null; };

/**
 * Who signed in: the email or service token from a verified Access token, or the dev email on localhost when Access
 * isn't set up. Null means nobody.
 */
export async function identity(req: Request, env: AuthEnv, now: number, fetcher: typeof fetch = fetch): Promise<{ email: string } | { machine: string } | null> {
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) {
    const host = new URL(req.url).hostname;
    return env.DEV_EMAIL && (host === "localhost" || host === "127.0.0.1") ? { email: env.DEV_EMAIL.toLowerCase() } : null;
  }
  const token = req.headers.get("cf-access-jwt-assertion");
  if (!token) return null;
  const c = await verify(token, env.ACCESS_TEAM, env.ACCESS_AUD, now, fetcher);
  if (!c) return null;
  if (c.email) return { email: c.email.toLowerCase() };
  return c.common_name ? { machine: c.common_name } : null;
}
