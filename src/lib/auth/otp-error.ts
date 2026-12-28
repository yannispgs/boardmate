/**
 * What a refused code request looks like, structurally. The SDK's own error
 * type stays in `src/lib/supabase`: this file reads two fields and decides one
 * thing, so it is worth keeping unit-testable on its own.
 */
export interface OtpFailure {
  message: string;
  /** GoTrue's stable error code; older servers only say it in words. */
  code?: string | null;
}

/**
 * The codes GoTrue answers with when the address is simply not one it knows.
 * A code request that may not create an account is refused as a « signup » —
 * which is exactly what it would otherwise have been.
 */
const UNKNOWN_CODES = new Set(["otp_disabled", "signup_disabled"]);

/** Same refusal, from a server that predates the `code` field. */
const UNKNOWN_MESSAGE = /signups?\s+not\s+allowed/i;

/**
 * Does this failure only mean « no account here goes by that address »?
 *
 * Told apart from a real breakdown — mailer down, database unreachable —
 * because the two deserve opposite answers. An unknown address must get the
 * very same « code envoyé » screen as a known one: any difference at all turns
 * the login form into a way of asking whether a given person has an account
 * here (OWASP A07). A breakdown must be admitted, or somebody sits waiting for
 * a mail that was never going to come.
 */
export function isUnknownAddress(failure: OtpFailure): boolean {
  if (failure.code != null && UNKNOWN_CODES.has(failure.code)) {
    return true;
  }

  return UNKNOWN_MESSAGE.test(failure.message);
}

/** GoTrue's code for both of its limits on mail sending (see below). */
const SEND_LIMIT_CODE = "over_email_send_rate_limit";

/**
 * The per-address pause, word for word as GoTrue words it (`internal/api/
 * errors.go`, `generateFrequencyLimitErrorMessage`): « For security purposes,
 * you can only request this after N seconds. ». Anchored and strict on
 * purpose: a wording we do not know is not this pause.
 */
const ADDRESS_PAUSE_MESSAGE =
  /^For security purposes, you can only request this after (\d+) seconds\.?$/;

/**
 * The seconds left of the pause GoTrue keeps between two mails to ONE address
 * (`max_frequency`), or `null` when this failure is not that pause. Nothing is
 * wrong then: the previous code is still valid and nobody has been refused
 * anything.
 *
 * The GLOBAL cap on mails (« email rate limit exceeded ») carries the very
 * same `over_email_send_rate_limit` code, so the code alone cannot tell them
 * apart: the message does. It stays a real failure, as does any message not
 * recognised here.
 */
export function addressPauseSeconds(failure: OtpFailure): number | null {
  if (failure.code !== SEND_LIMIT_CODE) {
    return null;
  }

  const left = ADDRESS_PAUSE_MESSAGE.exec(failure.message.trim());

  return left ? Number(left[1]) : null;
}

/**
 * Is this the per-address pause? On a login form, this error also gives away
 * that the address has an account (an unknown one is refused earlier, as a
 * signup): it must lead to the same screen as a send, see `signInWithEmail`.
 */
export function isAddressPause(failure: OtpFailure): boolean {
  return addressPauseSeconds(failure) !== null;
}

/** What is left of an address-like word once masked. */
const MASKED = "[address]";

/**
 * What a word of a message ends at. Only a space: a quote or a bracket may be
 * part of an address (`o'brien@x.fr`), so those around one are masked with it.
 */
const SEPARATOR = /(\s)/;

/**
 * The message with every word that holds an « @ » masked. Cut into words
 * first, rather than matched by one pattern around the « @ », so that the time
 * taken only grows with the length of the message.
 */
function maskAddresses(message: string): string {
  return message
    .split(SEPARATOR)
    .map(word => (word.includes("@") ? MASKED : word))
    .join("");
}

/**
 * What to log of a refused mail request: its name, code and status, which say
 * what broke — the name alone when the server could not be reached
 * (`AuthRetryableFetchError`: no code then). GoTrue's message is left out —
 * some quote the address (`Email address "x@y" is invalid`) and a log is no
 * place for it — except for the send limit, whose wording is what tells a
 * rewording of the pause from the global cap; even then, anything that looks
 * like an address is masked.
 */
export function logFields(
  failure: OtpFailure & { name?: string; status?: number },
): Record<string, unknown> {
  const { name, code, status } = failure;

  if (code !== SEND_LIMIT_CODE) {
    return { name, code, status };
  }

  return { name, code, status, message: maskAddresses(failure.message) };
}
