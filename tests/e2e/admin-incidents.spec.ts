import { expect, test } from "@playwright/test";

import { uniqueEmail } from "./utils/auth";
import { clearMailbox, waitForLoginCode } from "./utils/mailpit";
import { adminClient, createAdminAccount } from "./utils/supabase";

/**
 * Administration › Incidents, the owner's alone: no way in for anyone else,
 * administrators included, and — for the owner — an incident opened from the
 * alert e-mail's link, handled, its IP blocked then unblocked.
 */

// TEST-NET-2: never the browser's own address, so blocking it shuts nobody out.
const IP = "198.51.100.31";

test("an administrator who is not the owner sees no link, and gets a 404", async ({
  page,
}) => {
  // The shared e2e account is an administrator, never the owner.
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Administration", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Incidents" })).toHaveCount(0);

  expect((await page.goto("/admin/incidents"))?.status()).toBe(404);
  expect((await page.goto("/admin/incidents/1"))?.status()).toBe(404);
});

test("the owner opens an incident from the e-mail's link and handles it", async ({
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
  // Already processed: the cron would otherwise ban the friend within the
  // minute. The IP is the session's, declared by the caller (`ip_verified`
  // false, the default): the reaction never blocks it, the owner may.
  const { data: inserted, error: incidentError } = await db
    .from("security_incidents")
    .insert({
      kind: "out_of_app_login",
      user_id: friendId,
      email: friendEmail,
      ip: IP,
      country: "DE",
      user_agent: "curl/8.0",
      actions_taken: ["sessions_closed"],
      processed_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (incidentError || !inserted) {
    throw incidentError ?? new Error("no incident");
  }
  const incidentId: number = inserted.id;

  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });

  try {
    const page = await context.newPage();

    // The alert e-mail links to `${SITE_URL}/admin/incidents/<id>`, opened
    // signed out on the phone: the sign-in leads back to the fiche.
    await clearMailbox();
    await page.goto(`/admin/incidents/${incidentId}`);
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel("Adresse e-mail").fill(ownerEmail);
    await page.getByRole("button", { name: "Recevoir un code" }).click();
    await expect(page.getByText("Entre ton code")).toBeVisible();
    await page
      .getByLabel("Code de connexion")
      .fill(await waitForLoginCode(ownerEmail));
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(`/admin/incidents/${incidentId}`);

    const card = page.getByRole("region", { name: "Incident" });
    await expect(card).toContainText("Connexion hors de l'appli");
    await expect(card).toContainText(friendEmail);
    await expect(card).toContainText("À traiter");
    await expect(card).toContainText(`${IP} (annoncée, non vérifiée)`);
    await expect(
      page.getByRole("link", { name: "Voir ses sessions" }),
    ).toHaveAttribute("href", `/admin/connexions#${friendId}`);
    await expect(
      page.getByRole("heading", { name: "Journal du compte" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Modifications" }),
    ).toBeVisible();

    // The list, from Administration, shows it « À traiter »; its line opens
    // the same fiche.
    await page.goto("/admin");
    await page.getByRole("link", { name: "Incidents" }).click();
    await expect(page).toHaveURL(/\/admin\/incidents$/);
    const line = page.getByRole("link", {
      name: `Connexion hors de l'appli · ${friendEmail}`,
    });
    await expect(line).toContainText("À traiter");
    await expect(line).toContainText(`${IP} (annoncée, non vérifiée)`);
    await expect(line).toContainText("Sessions fermées");
    await line.click();
    await expect(page).toHaveURL(`/admin/incidents/${incidentId}`);

    await page.getByRole("button", { name: "Marquer traité" }).click();
    await expect(card).toContainText("Traité");
    await expect(card).not.toContainText("À traiter");
    await expect(
      page.getByRole("button", { name: "Marquer traité" }),
    ).toHaveCount(0);

    // Block the IP for an hour, then lift it.
    await page.getByRole("button", { name: "Bloquer l'IP…" }).click();
    await page.getByRole("button", { name: "1 h", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(`Bloquer l'IP ${IP} pendant 1 h ?`);
    await dialog.getByRole("button", { name: "Bloquer", exact: true }).click();
    await expect(card.getByText(/^Bloquée jusqu'au \d/)).toBeVisible();

    await page.getByRole("button", { name: "Débloquer l'IP" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Débloquer", exact: true })
      .click();
    await expect(card.getByText(/^Bloquée/)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Bloquer l'IP…" }),
    ).toBeVisible();

    const { data: blocked } = await db
      .from("blocked_ips")
      .select("ip")
      .eq("ip", IP);
    expect(blocked).toEqual([]);

    // Block the account for an hour: its card then stays in Connexions,
    // where « Voir ses sessions » lands on it.
    await page.getByRole("button", { name: "Bloquer le compte…" }).click();
    await page.getByRole("button", { name: "1 h", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Bloquer", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Débloquer le compte" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Voir ses sessions" }).click();
    await expect(page).toHaveURL(`/admin/connexions#${friendId}`);
    const friendCard = page.locator(`[id="${friendId}"]`);
    await expect(friendCard).toHaveAttribute("aria-label", friendEmail);
    await expect(friendCard).toBeInViewport();

    // Back on the list: handled.
    await page.goto("/admin/incidents");
    await expect(line).toContainText("Traité");
  } finally {
    await context.close();
    await db.from("blocked_ips").delete().eq("ip", IP);
    await db.from("security_incidents").delete().eq("id", incidentId);
    await db.from("app_owner").delete().eq("user_id", ownerId);
    await db.from("account_events").delete().in("user_id", [ownerId, friendId]);
    await db.auth.admin.deleteUser(friendId);
    await db.auth.admin.deleteUser(ownerId);
  }
});
