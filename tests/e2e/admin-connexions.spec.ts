import { expect, test } from "@playwright/test";

import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { adminClient, createAdminAccount } from "./utils/supabase";

/**
 * Administration › Connexions, the owner's alone: no way in for anyone else,
 * administrators included, and — for the owner — blocking then unblocking
 * another account.
 */

test("an administrator who is not the owner sees no link, and gets a 404", async ({
  page,
}) => {
  // The shared e2e account is an administrator, never the owner.
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Administration", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Connexions" })).toHaveCount(0);

  const response = await page.goto("/admin/connexions");

  expect(response?.status()).toBe(404);
});

test("the owner blocks another account for an hour, then unblocks it", async ({
  browser,
}) => {
  const db = adminClient();
  const ownerEmail = uniqueEmail("e2e-owner");
  const friendEmail = uniqueEmail("e2e-friend");
  const ownerId = await createAdminAccount(ownerEmail);
  const { data: friend, error } = await db.auth.admin.createUser({
    email: friendEmail,
    email_confirm: true,
  });
  if (error || !friend.user) {
    throw error ?? new Error("no friend account");
  }
  const friendId = friend.user.id;
  // The owner is a single row: a leftover one makes this insert fail loudly.
  const { error: ownerError } = await db
    .from("app_owner")
    .insert({ user_id: ownerId });
  if (ownerError) {
    throw new Error(`Failed to set the owner: ${ownerError.message}`);
  }

  const ownerContext = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const friendContext = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });

  try {
    // The friend needs an open session to be listed.
    await loginViaOtp(await friendContext.newPage(), friendEmail, {
      asAdmin: false,
    });
    const page = await ownerContext.newPage();
    await loginViaOtp(page, ownerEmail, { asAdmin: false });

    await page.goto("/admin");
    await page.getByRole("link", { name: "Connexions" }).click();
    await expect(page).toHaveURL(/\/admin\/connexions$/);

    // The owner's own card: the session in use, and nothing to block.
    const mine = page.getByRole("listitem", { name: ownerEmail });
    await expect(mine.getByText("Cet appareil")).toBeVisible();
    await expect(mine.getByRole("button", { name: "Bloquer…" })).toHaveCount(0);

    const card = page.getByRole("listitem", { name: friendEmail });
    await expect(
      card.getByRole("button", { name: "Déconnecter", exact: true }),
    ).toHaveCount(1);

    await card.getByRole("button", { name: "Bloquer…" }).click();
    await card.getByRole("button", { name: "1 h", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(`Bloquer ${friendEmail} pendant 1 h ?`);
    await dialog.getByRole("button", { name: "Bloquer", exact: true }).click();

    // Blocked, signed out, still listed so that it can be unblocked.
    await expect(card.getByText(/Bloqué · Jusqu'au \d/)).toBeVisible();
    await expect(card.getByText("Aucune session ouverte.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Bloquer…" })).toHaveCount(0);

    await card.getByRole("button", { name: "Débloquer" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Débloquer", exact: true })
      .click();

    // Unblocked and without a session: no longer listed.
    await expect(card).toHaveCount(0);
    const { data: after } = await db.auth.admin.getUserById(friendId);
    expect(after.user?.banned_until ?? null).toBeNull();
  } finally {
    await ownerContext.close();
    await friendContext.close();
    await db.from("app_owner").delete().eq("user_id", ownerId);
    await db.from("account_events").delete().in("user_id", [ownerId, friendId]);
    await db.auth.admin.deleteUser(friendId);
    await db.auth.admin.deleteUser(ownerId);
  }
});
