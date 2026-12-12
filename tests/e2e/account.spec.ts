import { expect, type Page, test } from "@playwright/test";

import { loginViaOtp } from "./utils/auth";
import { authorizeUrl, decide, exchange, registerClient } from "./utils/mcp";
import { adminClient } from "./utils/supabase";

const E2E_EMAIL = /e2e-session-.*@example\.com/;

/** The cards of one section of « Mon compte », found by its heading. */
function cardsOf(page: Page, heading: string) {
  return page
    .locator("section", {
      has: page.getByRole("heading", { name: heading, exact: true }),
    })
    .getByRole("listitem");
}

test("opens from « Plus » and shows the account", async ({ page }) => {
  await page.goto("/stats");

  await page.getByRole("button", { name: "Plus", exact: true }).click();
  await page.getByRole("link", { name: "Mon compte" }).click();

  await expect(page).toHaveURL(/\/account$/);
  await expect(
    page.getByRole("heading", { name: "Mon compte", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByText(E2E_EMAIL)).toBeVisible();
  await expect(cardsOf(page, "Appareils").first()).toContainText(
    "Cet appareil",
  );
  await expect(cardsOf(page, "Rôles").first()).toContainText("Administrateur");
});

test("signs out another device", async ({ page, browser }) => {
  await page.goto("/account");
  const email = (await page
    .getByRole("main")
    .getByText(E2E_EMAIL)
    .textContent()) as string;

  const other = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  await loginViaOtp(await other.newPage(), email, { asAdmin: false });

  await page.reload();
  const devices = cardsOf(page, "Appareils");
  await expect(devices).toHaveCount(2);
  await expect(page.getByText("Cet appareil", { exact: true })).toHaveCount(1);

  await devices
    .filter({ hasNotText: "Cet appareil" })
    .getByRole("button", { name: "Déconnecter" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Déconnecter" })
    .click();

  await expect(devices).toHaveCount(1);
  await expect(devices.first()).toContainText("Cet appareil");
  await expect(
    page.getByText("L'appareil peut garder l'accès jusqu'à une heure."),
  ).toBeVisible();

  await other.close();
});

test("revokes a Claude connection", async ({ page, request }) => {
  const clientId = await registerClient(request, "Claude E2E compte");

  try {
    const { href, verifier } = authorizeUrl(clientId);
    await page.goto(href);
    const redirected = await decide(page, "Autoriser");
    await exchange(
      request,
      clientId,
      redirected.searchParams.get("code") as string,
      verifier,
    );

    await page.goto("/account");
    const connections = cardsOf(page, "Connexions Claude");
    await expect(connections).toHaveCount(1);
    await expect(connections.first()).toContainText("Claude E2E compte");

    await connections.first().getByRole("button", { name: "Révoquer" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Révoquer" })
      .click();

    await expect(page.getByText("Aucune connexion Claude")).toBeVisible();
  } finally {
    // Tokens go with their client (`on delete cascade`).
    const { error } = await adminClient()
      .from("mcp_clients")
      .delete()
      .eq("id", clientId);
    expect(error).toBeNull();
  }
});
