import { type AuthFailure, isGateRefusal } from "@/lib/auth/gate-refusal";
import {
  type LoginTarget,
  reportAppRefusal,
  revokeLoginPass,
} from "@/lib/auth/login-pass";

/**
 * What every sign-in the app asked for does when its code (or link) fails:
 * the pass deposited for it dies, since left alive it would let the right
 * code through elsewhere; and a refusal by the gate although the app asked
 * (pass expired, a fault) is said to the database, so the incident is not
 * read as an attack. Nothing to do when the sign-in names no account. Best
 * effort, like the two calls: never throws.
 */
export async function settleFailedSignIn(
  target: LoginTarget,
  failure: AuthFailure,
): Promise<void> {
  if (!target.email && !target.authCode) {
    return;
  }

  await revokeLoginPass(target);
  if (isGateRefusal(failure)) {
    await reportAppRefusal(target);
  }
}
