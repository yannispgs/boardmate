import "server-only";

import { z } from "zod";

import { gateClient, loginPassSecret } from "@/lib/auth/login-pass";
import { cspAlertEmail } from "@/lib/security/csp-alert";
import type { CspViolation } from "@/lib/security/csp-report";
import { canSendMail, sendMail } from "@/lib/security/mailer";

/** `reserve_csp_alert`'s answer: null when no e-mail may leave. */
const Reservation = z
  .object({ id: z.number(), owner_email: z.string() })
  .nullable();

/** An error in one line, without the address an SMTP refusal quotes. */
function describe({ name, message }: Error): string {
  return `${name}: ${message}`
    .split(/\s+/)
    .map(word => (word.includes("@") ? "[address]" : word))
    .join(" ");
}

async function alertOn(violation: CspViolation, at: Date): Promise<void> {
  const secret = loginPassSecret();
  const { data } = await gateClient()
    .rpc("reserve_csp_alert", {
      p_secret: secret,
      p_directive: violation.directive,
      p_blocked: violation.blocked,
    })
    .throwOnError();
  const reservation = Reservation.parse(data);

  if (!reservation) {
    return;
  }

  await sendMail(reservation.owner_email, cspAlertEmail(violation, at));
  // Only now: an attempt that failed, or was cut short, may be made again in
  // an hour. Better the same alert twice than one lost.
  await gateClient()
    .rpc("confirm_csp_alert", { p_secret: secret, p_id: reservation.id })
    .throwOnError();
}

/**
 * Logs the violations, then e-mails the owner about each one the database
 * allows. Never throws: a failure goes to the server logs and does not hold
 * back the other alerts.
 */
export async function notifyViolations(
  violations: CspViolation[],
  at: Date,
): Promise<void> {
  for (const violation of violations) {
    console.warn("csp violation", JSON.stringify(violation));
  }

  // Before anything is reserved: a missing setting must not use up an attempt.
  if (!canSendMail()) {
    console.warn("csp alert not sent: no SMTP relay in this environment");

    return;
  }

  await Promise.all(
    violations.map(violation =>
      alertOn(violation, at).catch((error: Error) => {
        console.error("csp alert not sent:", describe(error));
      }),
    ),
  );
}
