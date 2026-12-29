import "server-only";

import { createTransport } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";

import type { AlertEmail } from "@/lib/security/alert-email";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing ${name}: the server cannot send the security alert e-mail. ` +
        "Set SMTP_HOST, SMTP_PORT and SMTP_FROM in the server's environment.",
    );
  }

  return value;
}

/**
 * Whether this environment has a relay to send through: the previews and the
 * e2e server have none.
 */
export function canSendMail(): boolean {
  return ["SMTP_HOST", "SMTP_PORT", "SMTP_FROM"].every(
    name => process.env[name],
  );
}

/**
 * Gives up within pg_net's own wait (5 s by default), so that the route's
 * answer — and its log — says whether the mail left, not that pg_net hung up.
 */
const CONNECTION_TIMEOUT_MS = 2000;
const GREETING_TIMEOUT_MS = 2000;
const SOCKET_TIMEOUT_MS = 3000;

/**
 * How to reach the SMTP relay of the environment: Brevo in prod (send-only
 * credentials), the local stack's Mailpit in tests (no login, so `SMTP_USER`
 * / `SMTP_PASS` are optional). Port 465 speaks TLS from the start; on any
 * other port, credentials are only ever sent after STARTTLS (`requireTLS`):
 * a relay or a man in the middle that does not offer it gets no password.
 */
export function transportOptions(): SMTPTransport.Options {
  const port = Number(required("SMTP_PORT"));
  const user = process.env.SMTP_USER;

  return {
    host: required("SMTP_HOST"),
    port,
    secure: port === 465,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: GREETING_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    ...(user
      ? { requireTLS: true, auth: { user, pass: process.env.SMTP_PASS } }
      : {}),
  };
}

/** Sends one e-mail through the environment's SMTP relay. */
export async function sendMail(to: string, mail: AlertEmail): Promise<void> {
  // NOSONAR below: TLS is decided by `transportOptions` — from the start on
  // port 465, else STARTTLS required whenever credentials are sent. Only the
  // local stack's Mailpit (no login, loopback) is spoken to in clear.
  const transport = createTransport(transportOptions()); // NOSONAR

  await transport.sendMail({ from: required("SMTP_FROM"), to, ...mail });
}
