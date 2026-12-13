/**
 * Dates as the screens show them: day and time, Paris time whatever the
 * device's own zone — the friends are in France. « 13 déc. 2026, 12:00 ».
 */
export const PARIS_DATE = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});
