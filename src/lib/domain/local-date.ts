/**
 * An instant as the screens show it: day and time on the reader's own clock
 * (CONVENTIONS §12), « 13 déc. 2026, 12:00 ». Called at render time, in the
 * browser: the screens that use it read their data client-side, so it is never
 * formatted on the server (UTC) first. The alert e-mail keeps Paris time
 * (`src/lib/security/alert-email.ts`).
 */
export function localDateTime(at: Date): string {
  return at.toLocaleString("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
