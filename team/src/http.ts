// Small pieces both Workers use: the review site and the public site.

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** A request that changes something must come from a page on this site (or from no page at all, like the Mac). */
export function crossSite(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin");
  if (req.method === "GET" || req.method === "HEAD" || !origin) return false;
  try { return new URL(origin).host !== url.host; } catch { return true; }
}
