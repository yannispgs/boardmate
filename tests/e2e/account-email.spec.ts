import { expect, test } from "@playwright/test";

import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { waitForCodeTo } from "./utils/mailpit";

// A fresh account each time: changing its address must not touch the shared
// one every other journey signs in with.
test.use({ storageState: { cookies: [], origins: [] } });

async function startChange(
  page: Parameters<typeof loginViaOtp>[0],
  newEmail: string,
) {
  await page.goto("/account");
  await page.getByRole("button", { name: "Changer" }).click();
  await page.getByLabel("Nouvelle adresse").fill(newEmail);
  await page.getByRole("button", { name: "Envoyer un code" }).click();
  await expect(
    page.getByLabel("Code reçu sur ton adresse actuelle"),
  ).toBeVisible();
}

test("changes the address after proving the current one", async ({ page }) => {
  const main = page.getByRole("main");
  const email = uniqueEmail("e2e-change");
  const newEmail = uniqueEmail("e2e-changed");
  await loginViaOtp(page, email);

  const since = Date.now();
  await startChange(page, newEmail);

  await page
    .getByLabel("Code reçu sur ton adresse actuelle")
    .fill(await waitForCodeTo(email, since));
  await page.getByRole("button", { name: "Valider" }).click();

  // Only the current address is proven: nothing has changed yet.
  await expect(page.getByLabel(`Code reçu sur ${newEmail}`)).toBeVisible();
  await expect(main.getByText(email, { exact: true })).toBeVisible();

  await page
    .getByLabel(`Code reçu sur ${newEmail}`)
    .fill(await waitForCodeTo(newEmail, since));
  await page.getByRole("button", { name: "Valider" }).click();

  await expect(main.getByText(newEmail, { exact: true })).toBeVisible();
  await expect(main.getByText(email, { exact: true })).toHaveCount(0);
  // The two code logins replaced the session: only this one is left.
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
});

test("refuses a wrong code and keeps the address", async ({ page }) => {
  const main = page.getByRole("main");
  const email = uniqueEmail("e2e-wrongcode");
  await loginViaOtp(page, email);

  await startChange(page, uniqueEmail("e2e-notchanged"));
  await page.getByLabel("Code reçu sur ton adresse actuelle").fill("000000");
  await page.getByRole("button", { name: "Valider" }).click();

  await expect(
    main.getByText("Code invalide ou expiré. Vérifie l'e-mail reçu."),
  ).toBeVisible();
  await expect(main.getByText(email, { exact: true })).toBeVisible();
});
