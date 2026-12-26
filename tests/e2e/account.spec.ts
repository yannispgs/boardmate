import { expect, type Page, test } from "@playwright/test";

import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { authorizeUrl, decide, exchange, registerClient } from "./utils/mcp";
import { adminClient, createAdminAccount } from "./utils/supabase";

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
  // GoTrue must have recorded a real browser, not the server runtime (« node »).
  // The session comes from the shared setup login, whatever project runs here.
  await expect(cardsOf(page, "Appareils").first()).toContainText(
    /(Chrome|Safari|Firefox|Edge)/,
  );
  await expect(cardsOf(page, "Rôles").first()).toContainText("Administrateur");
});

test("journal lists the current sign-in", async ({ browser }) => {
  // A fresh account, signed in here: its journal holds this sign-in and
  // nothing else, whatever the other tests did to the shared account.
  const db = adminClient();
  const email = uniqueEmail("e2e-journal");
  const userId = await createAdminAccount(email);
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  try {
    const page = await context.newPage();
    await loginViaOtp(page, email, { asAdmin: false });

    await page.goto("/account");

    await expect(
      page.getByRole("heading", { name: "Journal", exact: true }),
    ).toBeVisible();
    const journal = cardsOf(page, "Journal");
    await expect(journal).toHaveCount(1);
    await expect(
      journal.first().getByText("Connexion", { exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
    // The gate's rows outlive their account by design (no foreign key).
    for (const table of [
      "account_events",
      "approved_sessions",
      "login_passes",
    ] as const) {
      await db.from(table).delete().eq("user_id", userId);
    }
    await db.auth.admin.deleteUser(userId);
  }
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
  try {
    await loginViaOtp(await other.newPage(), email, { asAdmin: false });

    await page.reload();
    const devices = cardsOf(page, "Appareils");
    await expect(devices).toHaveCount(2);
    await expect(page.getByText("Cet appareil", { exact: true })).toHaveCount(
      1,
    );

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
  } finally {
    // The next test (and any re-run) starts from one device: drop whatever the
    // other context left.
    await other.close();
    await page.reload();
    await expect(cardsOf(page, "Appareils").first()).toBeVisible();
    const others = page.getByRole("button", {
      name: "Déconnecter tous les autres appareils",
    });
    if (await others.isVisible()) {
      await signOutAllOthers(page);
      await expect(cardsOf(page, "Appareils")).toHaveCount(1);
    }
  }
});

async function signOutAllOthers(page: Page) {
  await page
    .getByRole("button", { name: "Déconnecter tous les autres appareils" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Déconnecter" })
    .click();
}

test("signs out all the other devices at once", async ({ page, browser }) => {
  await page.goto("/account");
  const email = (await page
    .getByRole("main")
    .getByText(E2E_EMAIL)
    .textContent()) as string;

  const others = [
    await browser.newContext({ storageState: { cookies: [], origins: [] } }),
    await browser.newContext({ storageState: { cookies: [], origins: [] } }),
  ];
  const signOutOthers = page.getByRole("button", {
    name: "Déconnecter tous les autres appareils",
  });

  try {
    for (const context of others) {
      await loginViaOtp(await context.newPage(), email, { asAdmin: false });
    }

    await page.reload();
    const devices = cardsOf(page, "Appareils");
    await expect(devices).toHaveCount(3);

    await signOutAllOthers(page);

    await expect(devices).toHaveCount(1);
    await expect(devices.first()).toContainText("Cet appareil");
    await expect(
      page.getByText("L'appareil peut garder l'accès jusqu'à une heure."),
    ).toBeVisible();
    await expect(signOutOthers).toHaveCount(0);
  } finally {
    // The next test (and any re-run) starts from one device: drop whatever the
    // contexts left.
    await Promise.all(others.map(context => context.close()));
    await page.reload();
    await expect(cardsOf(page, "Appareils").first()).toBeVisible();
    if (await signOutOthers.isVisible()) {
      await signOutAllOthers(page);
      await expect(cardsOf(page, "Appareils")).toHaveCount(1);
    }
  }
});

test("« Se déconnecter » signs out only the device it is pressed on", async ({
  page,
  browser,
}) => {
  await page.goto("/account");
  const email = (await page
    .getByRole("main")
    .getByText(E2E_EMAIL)
    .textContent()) as string;

  const other = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });

  try {
    const otherPage = await other.newPage();
    await loginViaOtp(otherPage, email, { asAdmin: false });

    await page.reload();
    const devices = cardsOf(page, "Appareils");
    await expect(devices).toHaveCount(2);

    await otherPage.getByRole("button", { name: "Plus", exact: true }).click();
    await otherPage.getByRole("button", { name: "Se déconnecter" }).click();
    await expect(otherPage).toHaveURL(/\/login/);

    // This device keeps its session: only the other one is gone.
    await page.reload();
    await expect(page).toHaveURL(/\/account$/);
    await expect(devices).toHaveCount(1);
    await expect(devices.first()).toContainText("Cet appareil");
  } finally {
    await other.close();
  }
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
