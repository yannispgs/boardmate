import "server-only";

import { createTransport } from "nodemailer";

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
 * Sends one e-mail through the SMTP relay of the environment: Brevo in prod
 * (send-only credentials), the local stack's Mailpit in tests (no login, so
 * `SMTP_USER` / `SMTP_PASS` are optional). Port 465 speaks TLS from the
 * start; any other port upgrades with STARTTLS when the server offers it.
 */
export async function sendMail(to: string, mail: AlertEmail): Promise<void> {
  const port = Number(required("SMTP_PORT"));
  const user = process.env.SMTP_USER;
  const transport = createTransport({
    host: required("SMTP_HOST"),
    port,
    secure: port === 465,
    ...(user ? { auth: { user, pass: process.env.SMTP_PASS } } : {}),
  });

  await transport.sendMail({ from: required("SMTP_FROM"), to, ...mail });
}
