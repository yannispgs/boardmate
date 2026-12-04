/**
 * Where a sign-in link may send the user once it has opened a session: a page
 * of this site and nothing else.
 *
 * The `?next=` it carries is anybody's to write, so it is read as a path and
 * kept only if, resolved against this site, it is still on this site. Glued
 * after the origin as it came, `@evil.example` or `.evil.example` would have
 * named another host altogether — the link would have opened a real session
 * and handed the user to a stranger's page, under our address in the mail.
 *
 * Anything else falls back to the home page rather than failing: the session
 * is open either way, and the home page is a harmless place to land.
 */
export function safeNextPath(next: string | null, origin: string): string {
  if (!next?.startsWith("/")) {
    return "/";
  }

  const url = new URL(next, origin);

  return url.origin === origin
    ? `${url.pathname}${url.search}${url.hash}`
    : "/";
}
