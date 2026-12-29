import { createHash } from "node:crypto";

import { expect } from "vitest";

import type { TestUser } from "./client";
import { localSupabaseEnv } from "./env";

// Supabase Auth's own endpoints and the mails it sends, for the tests of what
// the database does when it writes an account or opens a session. Called as any
// holder of the public key could, without the app.

/** The local stack's mail catcher. */
export const MAILPIT = "http://127.0.0.1:54324";

/** The latest code mailed to `to` since `sinceMs` (sign-in or address change). */
export async function codeTo(to: string, sinceMs = 0): Promise<string> {
  const query = encodeURIComponent(`to:${to}`);
  let code = "";
  await expect
    .poll(
      async () => {
        const search = await fetch(`${MAILPIT}/api/v1/search?query=${query}`);
        const { messages } = (await search.json()) as {
          messages: {
            ID: string;
            Created: string;
            To: { Address: string }[];
          }[];
        };
        // The search matches substrings: `moved-x@…` is found for `x@…`.
        const latest = messages
          .filter(m => m.To.some(({ Address }) => Address === to))
          .filter(m => Date.parse(m.Created) >= sinceMs)
          .sort((a, b) => b.Created.localeCompare(a.Created))[0];
        if (!latest) {
          return "";
        }
        const mail = (await (
          await fetch(`${MAILPIT}/api/v1/message/${latest.ID}`)
        ).json()) as { Text: string; HTML: string };
        code =
          /(?:>|code:\s*)(\d{6,10})</i.exec(
            `${mail.Text}\n${mail.HTML}`,
          )?.[1] ?? "";

        return code;
      },
      { timeout: 15_000, interval: 250, message: `No code for ${to}` },
    )
    .not.toBe("");

  return code;
}

/** Supabase Auth's own verify. */
export async function verify(body: Record<string, string>) {
  const { url, anonKey } = localSupabaseEnv();
  const res = await fetch(`${url}/auth/v1/verify`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
      "X-Forwarded-For": "198.51.100.90",
    },
    body: JSON.stringify(body),
  });

  return { status: res.status, body: await res.json() };
}

/** The same check by link: where Supabase Auth sends the browser next. */
export async function followLink(email: string, code: string): Promise<URL> {
  const { url, anonKey } = localSupabaseEnv();
  const hash = createHash("sha224").update(`${email}${code}`).digest("hex");
  const link = new URL(`${url}/auth/v1/verify`);
  link.searchParams.set("type", "email_change");
  link.searchParams.set("apikey", anonKey);
  link.searchParams.set("token", `pkce_${hash}`);
  const res = await fetch(link, { redirect: "manual" });
  expect(res.status).toBe(303);

  return new URL(res.headers.get("location") ?? "", url);
}

/**
 * An address change asked for with the account's own session; `sentAt` is the
 * date the account then has for it, `oldCode` and `newCode` read the code mailed
 * to each address.
 */
export async function requestedChange(
  user: TestUser,
  newEmail = `moved-${user.email}`,
) {
  const since = Date.now();
  const { url, anonKey } = localSupabaseEnv();
  const account = `${url}/auth/v1/user`;
  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${user.accessToken}`,
  };
  const asked = await fetch(account, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: newEmail,
      code_challenge: createHash("sha256")
        .update("verifier")
        .digest("base64url"),
      code_challenge_method: "s256",
    }),
  });
  expect(asked.status).toBe(200);
  const read = await (await fetch(account, { headers })).json();

  return {
    newEmail,
    sentAt: read.email_change_sent_at as string,
    oldCode: () => codeTo(user.email, since),
    newCode: () => codeTo(newEmail, since),
  };
}

/** One of an address change's codes, verified by Supabase Auth. */
export function verifyChange(email: string, token: string) {
  return verify({ type: "email_change", email, token });
}
