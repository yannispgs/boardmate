import { expect, type Page, test } from "@playwright/test";

import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { waitForCodeTo } from "./utils/mailpit";
import { adminClient, createAdminAccount } from "./utils/supabase";

// A fresh account each time: changing its address must not touch the shared
// one every other journey signs in with.
test.use({ storageState: { cookies: [], origins: [] } });

const OLD_CODE = "Code reçu sur ton adresse actuelle";

/** A fresh account, signed in by code. Delete it with `deleteUser` after. */
async function signedIn(page: Page, prefix: string) {
  const email = uniqueEmail(prefix);
  const userId = await createAdminAccount(email);
  await loginViaOtp(page, email, { asAdmin: false });

  return { email, userId };
}

/** Asks for the change; both code fields show up. */
async function startChange(page: Page, newEmail: string) {
  await page.goto("/account");
  await page.getByRole("button", { name: "Changer" }).click();
  await page.getByLabel("Nouvelle adresse").fill(newEmail);
  await page.getByRole("button", { name: "Envoyer les codes" }).click();
  await expect(page.getByLabel(OLD_CODE)).toBeVisible();
  await expect(page.getByLabel(`Code reçu sur ${newEmail}`)).toBeVisible();
}

/** Types a code into one field and presses the « Valider » next to it. */
async function enterCode(page: Page, label: string, code: string) {
  const form = page.locator("form", { has: page.getByLabel(label) });
  await form.getByLabel(label).fill(code);
  await form.getByRole("button", { name: "Valider" }).click();
}

test("changes the address once both codes are confirmed", async ({ page }) => {
  const main = page.getByRole("main");
  const { email, userId } = await signedIn(page, "e2e-change");
  const newEmail = uniqueEmail("e2e-changed");

  try {
    const since = Date.now();
    await startChange(page, newEmail);

    await enterCode(page, OLD_CODE, await waitForCodeTo(email, since));

    // Only the current address is confirmed: nothing has changed yet.
    await expect(main.getByText("✓ Confirmé")).toHaveCount(1);
    await expect(page.getByLabel(OLD_CODE)).toHaveCount(0);
    await expect(main.getByText(email, { exact: true })).toBeVisible();

    await enterCode(
      page,
      `Code reçu sur ${newEmail}`,
      await waitForCodeTo(newEmail, since),
    );

    await expect(main.getByText(newEmail, { exact: true })).toBeVisible();
    await expect(main.getByText(email, { exact: true })).toHaveCount(0);
    // The second code opened a new session and revoked the one it replaced.
    await expect(
      page
        .locator("section", {
          has: page.getByRole("heading", { name: "Appareils", exact: true }),
        })
        .getByRole("listitem"),
    ).toHaveCount(1);

    await page.getByRole("button", { name: "Plus", exact: true }).click();
    await page.getByRole("button", { name: "Se déconnecter" }).click();
    await expect(page).toHaveURL(/\/login/);

    await loginViaOtp(page, newEmail, { asAdmin: false });
  } finally {
    await adminClient().auth.admin.deleteUser(userId);
  }
});

test("refuses a wrong code and keeps the address", async ({ page }) => {
  const main = page.getByRole("main");
  const { email, userId } = await signedIn(page, "e2e-wrongcode");

  try {
    await startChange(page, uniqueEmail("e2e-notchanged"));
    await enterCode(page, OLD_CODE, "000000");

    await expect(
      main.getByText("Code invalide ou expiré. Vérifie l'e-mail reçu."),
    ).toBeVisible();
    // The typed code survives the error.
    await expect(page.getByLabel(OLD_CODE)).toHaveValue("000000");
    await expect(main.getByText(email, { exact: true })).toBeVisible();
  } finally {
    await adminClient().auth.admin.deleteUser(userId);
  }
});
