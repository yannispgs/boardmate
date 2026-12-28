import { expect, type Page, test } from "@playwright/test";

import { uniqueEmail } from "./utils/auth";
import { clearMailbox } from "./utils/mailpit";
import { adminClient, createAdminAccount } from "./utils/supabase";

/**
 * The resend-code rate limit (exhaustive, full-suite only — untagged). After a
 * code is requested, the "Renvoyer le code" button is disabled with a live
 * countdown so users can't hammer the OTP endpoint.
 */

// Runs unauthenticated: drop the shared session for this file.
test.use({ storageState: { cookies: [], origins: [] } });

test("rate-limits the resend button with a countdown", async ({ page }) => {
  await clearMailbox();

  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(uniqueEmail("e2e-cooldown"));
  await page.getByRole("button", { name: "Recevoir un code" }).click();

  await expect(page.getByText("Entre ton code")).toBeVisible();

  // The resend control shows a countdown and is disabled while it runs.
  const resend = page.getByRole("button", {
    name: /Renvoyer le code \(\d+:\d{2}\)/,
  });
  await expect(resend).toBeVisible();
  await expect(resend).toBeDisabled();
});

/** Asks for a code from the address step, and waits for the code screen. */
async function askForCode(page: Page, email: string) {
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(page.getByText("Entre ton code")).toBeVisible();
}

/** The resend button, whatever its countdown says. */
function resendButton(page: Page) {
  return page.getByRole("button", { name: /^Renvoyer le code/ });
}

// The two must behave alike, or the countdown would tell who has an account.
for (const known of [true, false]) {
  test(`goes on with the countdown of ${known ? "a known" : "an unknown"} address entered again`, async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-again");
    const userId = known ? await createAdminAccount(email) : "";

    try {
      await page.clock.install();
      await page.goto("/login");
      await askForCode(page, email);
      await expect(resendButton(page)).toHaveText(/\((5:00|4:\d{2})\)/);

      await page.clock.fastForward("03:00");
      await page.getByRole("button", { name: "Changer d'adresse" }).click();
      await askForCode(page, email);
      await expect(resendButton(page)).toHaveText(/\((2:00|1:\d{2})\)/);

      // Another address has a countdown of its own, and does not lose this one.
      await page.getByRole("button", { name: "Changer d'adresse" }).click();
      await askForCode(page, uniqueEmail("e2e-other"));
      await expect(resendButton(page)).toHaveText(/\((5:00|4:\d{2})\)/);

      await page.getByRole("button", { name: "Changer d'adresse" }).click();
      await askForCode(page, email);
      await expect(resendButton(page)).toHaveText(/\((2:00|1:\d{2})\)/);
    } finally {
      if (userId) {
        await adminClient().auth.admin.deleteUser(userId);
      }
    }
  });
}

test("starts the countdown again on a resend, not on a failed one", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/login");
  await askForCode(page, uniqueEmail("e2e-resend"));

  // The countdown ends, then time goes by.
  await page.clock.fastForward("05:00");
  await expect(resendButton(page)).toHaveText("Renvoyer le code");
  await page.clock.fastForward("02:00");

  // A resend the server turns down, for the address it is sent with.
  const address = page
    .locator("form", { has: resendButton(page) })
    .locator('input[name="email"]');
  const email = await address.inputValue();
  await address.evaluate((input: HTMLInputElement) => {
    input.value = "nope";
  });
  await resendButton(page).click();
  await expect(
    page.getByText("Renseigne une adresse e-mail valide."),
  ).toBeVisible();
  await expect(resendButton(page)).toHaveText("Renvoyer le code");
  await expect(resendButton(page)).toBeEnabled();

  // One that goes through. Every label the button takes is noted, as a wrong
  // one would only be there for a frame.
  await address.evaluate((input: HTMLInputElement, value) => {
    input.value = value;
  }, email);
  const labels = await resendButton(page).evaluateHandle(button => {
    const seen: (string | null)[] = [];
    new MutationObserver(() => seen.push(button.textContent)).observe(button, {
      characterData: true,
      childList: true,
      subtree: true,
    });

    return seen;
  });
  await resendButton(page).click();
  await expect(resendButton(page)).toHaveText(/\((5:00|4:\d{2})\)/);
  await expect(resendButton(page)).toBeDisabled();

  const [first, second] = await labels.jsonValue();
  expect(first).toBe("Envoi…");
  expect(second).toMatch(/\((5:00|4:5\d)\)/);
});
