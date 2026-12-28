/**
 * The pause Supabase Auth keeps between two mails to the same address
 * (`[auth.email] max_frequency`, hosted: Auth settings > « Minimum interval
 * per user »). It is set to 5 minutes on the hosted projects; the local stack
 * keeps 1 s so the tests do not wait (supabase/config.toml).
 *
 * The single place the app reads that value from: the resend button and the
 * texts that mention it derive from it. The e-mail change does not need it: it
 * says how long GoTrue itself reports to be left. During the pause no new code
 * goes out and the previous one stays valid (codes last an hour), which is
 * what makes asking for a login code again harmless.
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

/**
 * The instant (ms) a new code may be asked for, when one was just asked.
 * `previousMs` is the deadline an earlier request for the same address left:
 * still ahead, it stands, as asking again during the pause sends nothing and
 * so does not start it over. It only knows what this browser asked for, never
 * what the server did with it: the answer is the same for an address without
 * an account.
 */
export function resendDeadline(nowMs: number, previousMs = 0): number {
  return previousMs > nowMs ? previousMs : nowMs + MAIL_INTERVAL_S * 1000;
}

/**
 * The deadline once a resend was answered: a failed one sent nothing and does
 * not lock the button, so the deadline stays the one it had.
 */
export function deadlineAfterResend(
  answer: { sent?: boolean },
  nowMs: number,
  previousMs: number,
): number {
  return answer.sent ? resendDeadline(nowMs, previousMs) : previousMs;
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
