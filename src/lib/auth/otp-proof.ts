/** How long a login by e-mail code counts as proof of control of that address. */
export const FRESH_OTP_MAX_AGE_S = 600;

interface AccessTokenClaims {
  session_id?: string;
  amr?: { method?: string; timestamp?: number }[];
}

/** Claims of an access token already vetted by `getUser()` — not verified here. */
export function accessTokenClaims(token: string): AccessTokenClaims {
  const payload = token.split(".")[1] ?? "";

  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

/**
 * Whether the session was opened by an e-mail code within the last
 * {@link FRESH_OTP_MAX_AGE_S} seconds (`amr` carries the method and time of
 * each login). A password or older login does not prove the mailbox is still
 * in the user's hands.
 */
export function hasFreshOtpProof(
  claims: AccessTokenClaims,
  nowMs: number,
): boolean {
  return (claims.amr ?? []).some(
    entry =>
      entry.method === "otp" &&
      typeof entry.timestamp === "number" &&
      nowMs / 1000 - entry.timestamp <= FRESH_OTP_MAX_AGE_S &&
      entry.timestamp <= nowMs / 1000 + 60,
  );
}
