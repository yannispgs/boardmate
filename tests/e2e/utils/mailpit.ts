import { expect } from "@playwright/test";

import { localStack } from "./local-env";

/**
 * The local Supabase stack catches outgoing email in **Mailpit** (the
 * connection URL is still exposed as `INBUCKET_URL` for historical reasons).
 * These helpers read the login OTP straight out of the catcher, so the e2e
 * login flow exercises the real email round-trip without a real inbox.
 */

interface MailpitSummary {
  ID: string;
  Created: string;
}

interface MailpitSearch {
  messages: MailpitSummary[];
}

interface MailpitMessage {
  Text: string;
  HTML: string;
}

const POLL_INTERVAL_MS = 250;
const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Polls Mailpit until a login email addressed to `email` arrives, then returns
 * the 6–10 digit OTP it contains: the block under « Ton code de connexion », or
 * "enter the code: 123456" on a stack started before that template.
 */
export async function waitForLoginCode(
  email: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<string> {
  return pollForCode(email, 0, LOGIN_CODE, timeoutMs, "login code");
}

/**
 * Like {@link waitForLoginCode} but for any mail to `email` received at or
 * after `sinceMs` (epoch), whatever its template — the code alone in a
 * block (`>123456<`) or after "enter the code:".
 * `sinceMs` keeps an earlier login code to the same address from being read.
 */
export async function waitForCodeTo(
  email: string,
  sinceMs: number,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<string> {
  return pollForCode(email, sinceMs, ANY_CODE, timeoutMs, "code");
}

/**
 * The sign-in link of the latest login mail to `email` — the same mail as
 * {@link waitForLoginCode}, which carries both. The link goes to Supabase's
 * `/auth/v1/verify`, which sends the browser on to the app's `/auth/callback`
 * with a PKCE code.
 */
export async function waitForLoginLink(
  email: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<string> {
  const href = await pollForCode(email, 0, LOGIN_LINK, timeoutMs, "login link");

  return href.replaceAll("&amp;", "&");
}

const LOGIN_CODE =
  /(?:enter the code:\s*|code de connexion :<\/p>\s*<p[^>]*>)(\d{6,10})/i;
const LOGIN_LINK = /href="([^"]*\/auth\/v1\/verify\?[^"]*)"/i;
const ANY_CODE = /(?:>|code:\s*)(\d{6,10})</i;

/**
 * Playwright's own poller (`expect.poll`) retries the lookup until a matching
 * mail holds a code, so the wait has no hand-rolled sleep loop.
 */
async function pollForCode(
  email: string,
  sinceMs: number,
  pattern: RegExp,
  timeoutMs: number,
  what: string,
): Promise<string> {
  const { inbucketUrl } = localStack();
  let code = "";

  await expect
    .poll(
      async () => {
        const id = await latestMessageId(inbucketUrl, email, sinceMs);
        code = (id && (await extractCode(inbucketUrl, id, pattern))) ?? "";

        return code;
      },
      {
        message: `No ${what} for ${email} within ${timeoutMs}ms`,
        timeout: timeoutMs,
        intervals: [POLL_INTERVAL_MS],
      },
    )
    .not.toBe("");

  return code;
}

async function latestMessageId(
  base: string,
  email: string,
  sinceMs = 0,
): Promise<string | null> {
  const query = encodeURIComponent(`to:${email}`);
  const res = await fetch(`${base}/api/v1/search?query=${query}`);
  if (!res.ok) {
    return null;
  }

  const body = (await res.json()) as MailpitSearch;
  const sorted = body.messages
    .filter(message => Date.parse(message.Created) >= sinceMs)
    .sort((a, b) => b.Created.localeCompare(a.Created));

  return sorted[0]?.ID ?? null;
}

async function extractCode(
  base: string,
  id: string,
  pattern: RegExp,
): Promise<string | null> {
  const res = await fetch(`${base}/api/v1/message/${id}`);
  if (!res.ok) {
    return null;
  }

  const message = (await res.json()) as MailpitMessage;
  const source = `${message.Text}\n${message.HTML}`;
  const match = pattern.exec(source);

  return match?.[1] ?? null;
}

/**
 * Whether the catcher holds anything at all for `email`. Only worth asserting
 * once something *else* has been received in the meantime — an absence read too
 * early only says the mail has not arrived yet.
 */
export async function hasMailFor(email: string): Promise<boolean> {
  const { inbucketUrl } = localStack();

  return (await latestMessageId(inbucketUrl, email)) !== null;
}

/** Empties the mail catcher so a previous run's codes can't be mistaken. */
export async function clearMailbox(): Promise<void> {
  const { inbucketUrl } = localStack();
  await fetch(`${inbucketUrl}/api/v1/messages`, { method: "DELETE" });
}
