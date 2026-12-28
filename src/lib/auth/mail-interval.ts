/**
 * The pause Supabase Auth keeps between two mails to the same address
 * (`[auth.email] max_frequency`, hosted: Auth settings > « Minimum interval
 * per user »). It is set to 5 minutes on the hosted projects; the local stack
 * keeps 1 s so the tests do not wait (supabase/config.toml).
 *
 * The single place the app reads that value from: the resend button, the
 * texts that mention it and the e-mail change all derive from it. During the
 * pause no new code goes out and the previous one stays valid (codes last an
 * hour), which is what makes asking again harmless.
 */
export const MAIL_INTERVAL_S = 300;

/** The same pause in whole minutes, for the texts. */
export const MAIL_INTERVAL_MIN = MAIL_INTERVAL_S / 60;

/** What the code screen says about a code asked for during the pause. */
export const CODE_STILL_VALID = `Un code demandé il y a moins de ${MAIL_INTERVAL_MIN} minutes reste valable : utilise le dernier reçu.`;

/** « 4:59 » for a countdown of 299 seconds. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));

  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
