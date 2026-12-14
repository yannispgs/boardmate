/** Where a blocked IP is shown instead of any page. */
export const BLOCKED_PATH = "/acces-bloque";

/**
 * Request header the proxy sets when it rewrites a blocked IP's request to
 * {@link BLOCKED_PATH}. After a rewrite the browser's URL (and so
 * `usePathname()`) is still the page asked for, so the layout reads this
 * instead to leave out everything around the page — the bottom bar and the
 * account's e-mail in it. The proxy drops a copy sent by the visitor.
 */
export const BLOCKED_HEADER = "x-boardmate-blocked";
