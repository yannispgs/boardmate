import { expect, vi } from "vitest";

// The local stack's mail catcher (SMTP on 54325, see config.toml), read back
// through its API. The inbox is shared: only ever look at, or delete, the
// messages of the test's own accounts.

const MAILPIT = "http://127.0.0.1:54324";

interface MailSummary {
  ID: string;
  Subject: string;
  Created: string;
  To: Array<{ Address: string }>;
}

interface Mail extends MailSummary {
  Text: string;
  HTML: string;
}

/**
 * Pins the app's SMTP settings to Mailpit, whatever the shell says: a test
 * must never reach a real relay (only prod sends e-mails).
 */
export function stubSmtp(): void {
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", "54325");
  vi.stubEnv("SMTP_FROM", "Boardmate <alertes@boardmate.test>");
  vi.stubEnv("SMTP_USER", undefined);
  vi.stubEnv("SMTP_PASS", undefined);
}

export async function mailsTo(address: string): Promise<MailSummary[]> {
  const query = encodeURIComponent(`to:${address}`);
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${query}`);
  const { messages } = (await res.json()) as { messages: MailSummary[] };

  // The search matches substrings: `moved-x@…` is found for `x@…`.
  return messages.filter(({ To }) =>
    To.some(({ Address }) => Address === address),
  );
}

export async function readMail({ ID }: MailSummary): Promise<Mail> {
  const res = await fetch(`${MAILPIT}/api/v1/message/${ID}`);

  return res.json();
}

/** The single message `address` got, once it is there. */
export async function onlyMailTo(address: string): Promise<Mail> {
  const mail = await vi.waitFor(async () => {
    const mails = await mailsTo(address);
    expect(mails).toHaveLength(1);

    return mails[0];
  });

  return readMail(mail);
}

/** Deletes the messages `address` got, and no other. */
export async function dropMailsTo(address: string): Promise<void> {
  const ids = (await mailsTo(address)).map(mail => mail.ID);

  // An empty list would delete every message.
  if (ids.length > 0) {
    await fetch(`${MAILPIT}/api/v1/messages`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ IDs: ids }),
    });
  }
}
