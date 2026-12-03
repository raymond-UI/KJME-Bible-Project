// Small pieces both Workers use: the review site and the public site.

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** A request that changes something must come from a page on this site (or from no page at all, like the Mac). */
export function crossSite(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin");
  if (req.method === "GET" || req.method === "HEAD" || !origin) return false;
  try { return new URL(origin).host !== url.host; } catch { return true; }
}

/** An error whose message is written for the person who sent the request. Any other error is the site's own fault. */
export class Told extends Error {}
/** The check a helper had open was changed while they had it: the page loads it again. */
export class Stale extends Told {}

/** The response for an error: a Told one's message, else a plain "try later", with the real error kept in the log. */
export function failure(e: unknown): Response {
  if (e instanceof Told) return json({ error: e.message, ...(e instanceof Stale ? { stale: true } : {}) }, e instanceof Stale ? 409 : 400);
  console.error(e);
  return json({ error: "The site is busy right now. Try again in a little while." }, 503);
}
