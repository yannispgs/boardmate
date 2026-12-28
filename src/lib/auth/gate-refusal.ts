/** What a failed auth call looks like, structurally (an `AuthError`). */
export interface AuthFailure {
  status?: number;
  code?: string | null;
  message: string;
}

/**
 * The one answer of the `login_gate` hook, whatever the reason
 * (`supabase/migrations/20261213130000_login_gate_hook.sql`, `c_refusal`).
 */
const GATE_MESSAGE = "Connexion refusée";

/**
 * Did the login gate refuse a session the app asked for? Told apart by its
 * message, not by the status alone: GoTrue also answers 403 to a wrong or
 * expired code (`otp_expired`), and reporting those as refusals by the gate
 * would turn a real incident of the same minute into an « internal refusal »
 * — a way for anyone typing wrong codes to shield a direct attack.
 */
export function isGateRefusal(failure: AuthFailure | null): boolean {
  return failure?.status === 403 && failure.message === GATE_MESSAGE;
}

/** Supabase Auth's own words when the database refuses to write the address. */
const ADDRESS_CHANGE_MESSAGE = "Error confirm email";

/**
 * Did the database refuse an address change
 * (`supabase/migrations/20261228140000_email_change_pass.sql`)? Supabase Auth
 * answers its client with an internal error of that message; any other one is
 * an outage.
 */
export function isAddressChangeRefusal(failure: AuthFailure): boolean {
  return (
    isGateRefusal(failure) ||
    (failure.status === 500 && failure.message === ADDRESS_CHANGE_MESSAGE)
  );
}
