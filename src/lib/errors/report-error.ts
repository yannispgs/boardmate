import {
  CLIENT_ERROR_ENDPOINT,
  describeClientError,
} from "@/lib/errors/client-error";

/**
 * Sends what went wrong to the server logs, from the browser. The screen says
 * something generic (« Enregistrement impossible. Réessaie. »); the message,
 * the stack and the digest go here.
 *
 * Fire and forget: `keepalive` lets the request outlive a page being left, and
 * nothing waits on it. A report that cannot be sent is dropped without a word —
 * reporting an error must never become a second one.
 *
 * @param cause what was thrown
 * @param context which part of the app caught it, to find it in the logs
 */
export function reportError(cause: unknown, context: string): void {
  try {
    // The path, never the query string: a query can carry a code or a token.
    const path = globalThis.location?.pathname ?? "";
    const report = describeClientError(cause, context, path);

    void fetch(CLIENT_ERROR_ENDPOINT, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    }).catch(() => undefined);
  } catch {
    // No `fetch` at all (a very old browser): nothing to report with.
  }
}
