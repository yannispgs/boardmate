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

/**
 * What the code screen says about asking again. True for everyone, whatever
 * happened to the code: a code still valid is the latest one, one already
 * used is not, and no new one comes before the interval is over.
 */
export const CODE_STILL_VALID = `Un code demandé il y a moins de ${MAIL_INTERVAL_MIN} minutes reste valable s'il n'a pas déjà servi : utilise le dernier reçu. Sinon, attends ${MAIL_INTERVAL_MIN} minutes avant d'en redemander un.`;

/** The instant (ms) a new code may be asked for, when one was just asked. */
export function resendDeadline(nowMs: number): number {
  return nowMs + MAIL_INTERVAL_S * 1000;
}

/**
 * Whole seconds left before `deadlineMs`, from the clock rather than from
 * ticks counted: a timer stops in the background (a locked phone), a clock
 * does not. Never below zero.
 */
export function secondsLeft(deadlineMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

/** « 4:59 » for a countdown of 299 seconds. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));

  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
