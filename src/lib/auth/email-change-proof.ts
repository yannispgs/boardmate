import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { loginPassSecret } from "@/lib/auth/login-pass";

/** One send of codes: the account, both its addresses, and when it went out. */
export interface PendingEmailChange {
  userId: string;
  oldEmail: string;
  newEmail: string;
  /**
   * `email_change_sent_at`, which a resend changes: the text Supabase Auth gave,
   * to the microsecond. Never through a `Date`, which stops at the millisecond.
   */
  sentAt: string;
}

/** What this signature is about: the secret signs nothing else by this name. */
const PURPOSE = "boardmate:email-change:old-address-proven:v1";

/** How long the codes of one send live (Supabase Auth's `otp_expiry`: 1 h). */
const CODE_LIFETIME_MS = 60 * 60 * 1000;

/**
 * Says, signed by the server, that the current address's code was proven for
 * this very send, whose date it carries. The form keeps it, so correcting the
 * new address's code does not ask for the other one again.
 */
export function signOldAddressProof(change: PendingEmailChange): string {
  const signature = createHmac("sha256", loginPassSecret())
    .update(
      JSON.stringify([
        PURPOSE,
        change.userId,
        change.oldEmail,
        change.newEmail,
        change.sentAt,
      ]),
    )
    .digest("base64url");

  return `${signature}.${change.sentAt}`;
}

/**
 * The change `proof` was signed for, its send's date being the one the proof
 * carries. Null unless it is the server's own, for what the account has under
 * way (`current`), while the codes of that send still live.
 */
export function provenChange(
  proof: string | undefined,
  current: PendingEmailChange,
): PendingEmailChange | null {
  // An unreadable date compares false: not live.
  const live = Date.now() < Date.parse(current.sentAt) + CODE_LIFETIME_MS;
  if (!proof || !live) {
    return null;
  }

  const given = Buffer.from(proof);
  const expected = Buffer.from(signOldAddressProof(current));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }

  return { ...current, sentAt: proof.slice(proof.indexOf(".") + 1) };
}
