import { expect, type Page, test } from "@playwright/test";

import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { waitForCodeTo } from "./utils/mailpit";
import { adminClient, createAdminAccount } from "./utils/supabase";

// A fresh account each time: changing its address must not touch the shared
// one every other journey signs in with.
test.use({ storageState: { cookies: [], origins: [] } });

const OLD_CODE = "Code reçu sur ton adresse actuelle";

/**
 * A fresh account, signed in by code. `account.userId` is set as soon as the
 * account exists, so a `finally` can delete it even if the login fails.
 */
async function signIn(page: Page, account: { userId: string }, email: string) {
  account.userId = await createAdminAccount(email);
  await loginViaOtp(page, email, { asAdmin: false });
}

/** Deletes the account made by {@link signIn}, if it got that far. */
async function deleteAccount(account: { userId: string }) {
  if (account.userId) {
    await adminClient().auth.admin.deleteUser(account.userId);
  }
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
  const email = uniqueEmail("e2e-change");
  const newEmail = uniqueEmail("e2e-changed");
  const account = { userId: "" };

  try {
    await signIn(page, account, email);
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
    // The second code opened a session, closed at once: this one stays.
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
    await deleteAccount(account);
  }
});

/** `session_id` of the session the browser's cookies hold. */
function sessionIdIn(cookies: { name: string; value: string }[]): string {
  const raw = cookies
    .filter(({ name }) => /^sb-.*-auth-token(\.\d+)?$/.test(name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ value }) => value)
    .join("")
    .replace(/^base64-/, "");
  const token = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));

  return JSON.parse(
    Buffer.from(token.access_token.split(".")[1], "base64url").toString("utf8"),
  ).session_id;
}

test("stays signed in when a request sent before the change is answered after it", async ({
  page,
  context,
}) => {
  const main = page.getByRole("main");
  const email = uniqueEmail("e2e-stale");
  const newEmail = uniqueEmail("e2e-staled");
  const account = { userId: "" };

  try {
    await signIn(page, account, email);
    const since = Date.now();
    await startChange(page, newEmail);
    await enterCode(page, OLD_CODE, await waitForCodeTo(email, since));
    await expect(main.getByText("✓ Confirmé")).toHaveCount(1);

    // The cookies a request leaving now would carry: a link prefetch, say,
    // still on its way while the second code goes through.
    const cookies = await context.cookies();
    const before = cookies
      .map(({ name, value }) => `${name}=${value}`)
      .join("; ");

    await enterCode(
      page,
      `Code reçu sur ${newEmail}`,
      await waitForCodeTo(newEmail, since),
    );
    await expect(main.getByText(newEmail, { exact: true })).toBeVisible();
    // The browser kept its session: the one the second code opened was closed.
    expect(sessionIdIn(await context.cookies())).toBe(sessionIdIn(cookies));

    // That request is answered only now, after the change.
    await page.route(
      url => url.searchParams.has("stale"),
      async route => {
        const response = await route.fetch({
          headers: { ...route.request().headers(), cookie: before },
          maxRedirects: 0,
        });
        await route.fulfill({ response });
      },
    );
    await page.evaluate(() => fetch("/login?stale=1"));

    await page.reload();
    await expect(page).toHaveURL(/\/account$/);
    await expect(main.getByText(newEmail, { exact: true })).toBeVisible();
  } finally {
    await deleteAccount(account);
  }
});

test("refuses a wrong code and keeps the address", async ({ page }) => {
  const main = page.getByRole("main");
  const email = uniqueEmail("e2e-wrongcode");
  const account = { userId: "" };

  try {
    await signIn(page, account, email);
    await startChange(page, uniqueEmail("e2e-notchanged"));
    await enterCode(page, OLD_CODE, "000000");

    await expect(
      main.getByText("Code invalide ou expiré. Vérifie l'e-mail reçu."),
    ).toBeVisible();
    // The typed code survives the error.
    await expect(page.getByLabel(OLD_CODE)).toHaveValue("000000");
    await expect(main.getByText(email, { exact: true })).toBeVisible();
  } finally {
    await deleteAccount(account);
  }
});

/** The address GoTrue holds for the account, read through the admin API. */
async function storedEmail(userId: string) {
  const { data } = await adminClient().auth.admin.getUserById(userId);
  return data.user?.email;
}

test("cancels the change after the codes were sent", async ({ page }) => {
  const main = page.getByRole("main");
  const email = uniqueEmail("e2e-cancel");
  const account = { userId: "" };

  try {
    await signIn(page, account, email);
    await startChange(page, uniqueEmail("e2e-cancelled"));

    await page.getByRole("button", { name: "Annuler" }).click();

    await expect(page.getByLabel(OLD_CODE)).toHaveCount(0);
    await expect(main.getByText(email, { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "Changer" })).toBeVisible();
    // The spec's guarantee (the old address stays active), not the button: GoTrue
    // only switches after both codes, so this holds whatever « Annuler » does.
    expect(await storedEmail(account.userId)).toBe(email);
  } finally {
    await deleteAccount(account);
  }
});

test("cancels the change before sending the codes", async ({ page }) => {
  const main = page.getByRole("main");
  const email = uniqueEmail("e2e-cancel-early");
  const account = { userId: "" };

  try {
    await signIn(page, account, email);
    await page.goto("/account");
    await main.getByRole("button", { name: "Changer" }).click();
    await main.getByLabel("Nouvelle adresse").fill(uniqueEmail("e2e-unsent"));

    await main.getByRole("button", { name: "Annuler" }).click();

    await expect(main.getByLabel("Nouvelle adresse")).toHaveCount(0);
    await expect(main.getByText(email, { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "Changer" })).toBeVisible();
    // The spec's guarantee (the old address stays active), not the button: GoTrue
    // only switches after both codes, so this holds whatever « Annuler » does.
    expect(await storedEmail(account.userId)).toBe(email);
  } finally {
    await deleteAccount(account);
  }
});
