import { expect, type Page } from "@playwright/test";

import { clearMailbox, waitForLoginCode } from "./mailpit";
import { createAdminAccount } from "./supabase";

/** A throwaway, unique e-mail so each login mints a fresh local user. */
export function uniqueEmail(prefix = "e2e"): string {
  // This address only has to be unique within a test run, never unguessable —
  // nothing is derived from it, so a weak PRNG is the right tool.
  const rand = Math.random().toString(36).slice(2, 8); // NOSONAR
  return `${prefix}-${Date.now()}-${rand}@example.com`;
}

/**
 * GoTrue refuses a second code to the same address within `max_frequency` of
 * the previous one (`[auth.email]` in supabase/config.toml: 1 s), even once
 * that code was used: `over_email_send_rate_limit`, which the login page shows
 * as the code screen all the same, with no new code behind it (the app treats
 * the pause as a send, see `isAddressPause`). Two sign-ins in a row for one
 * address can come closer than that on a fast runner, so each request waits
 * for its turn — a margin past the second.
 */
const CODE_REQUEST_GAP_MS = 1500;
const nextCodeRequestAt = new Map<string, number>();

/** Waits until a new code may be asked for `email`, and books that slot. */
async function waitForCodeRequestSlot(email: string): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextCodeRequestAt.get(email) ?? 0);
  nextCodeRequestAt.set(email, slot + CODE_REQUEST_GAP_MS);
  if (slot > now) {
    await new Promise(resolve => setTimeout(resolve, slot - now));
  }
}

/**
 * Drives the real two-step login UI end-to-end: request a code for `email`,
 * read it back from the mail catcher, enter it, and wait to land authenticated
 * on the home page. This is the genuine OTP round-trip (OWASP A07 surface), not
 * a programmatic session injection.
 */
export async function loginViaOtp(
  page: Page,
  email: string,
  { asAdmin = true }: { asAdmin?: boolean } = {},
): Promise<void> {
  if (asAdmin) {
    await createAdminAccount(email);
  }

  await clearMailbox();

  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(email);
  await waitForCodeRequestSlot(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();

  // Step 2 appears once the code is sent.
  await expect(page.getByText("Entre ton code")).toBeVisible();

  const code = await waitForLoginCode(email);
  await page.getByLabel("Code de connexion").fill(code);
  await page.getByRole("button", { name: "Se connecter" }).click();

  // verifyCode redirects home; the login UI must be gone.
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("button", { name: "Se connecter" })).toHaveCount(
    0,
  );
}
