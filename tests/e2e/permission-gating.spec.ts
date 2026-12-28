import { expect, type Page, test } from "@playwright/test";

import { adminClient } from "./utils/supabase";

/**
 * Runs `act`, which starts or stops a simulation, and comes back once the
 * document load it fires has replaced the page. Starting loads the home screen
 * and stopping the Rôles tab, so the mark below covers both.
 *
 * Marking the current document and waiting for the mark to be gone is the
 * readiness condition, because what the page *shows* cannot tell the two
 * documents apart: while the load is committing there is briefly nothing on
 * screen, which satisfies « the banner is gone » exactly as the loaded page
 * does — and the navigation that follows is then aborted by the load still
 * landing.
 */
async function reloading(page: Page, act: () => Promise<void>) {
  await page.evaluate(() => {
    document.documentElement.dataset.beforeReload = "1";
  });

  await act();

  await expect(page.locator("html:not([data-before-reload])")).toHaveCount(1);
}

/** Creates a role holding exactly these permissions, and returns its id. */
async function seedRole(label: string, keys: string[]): Promise<string> {
  const admin = adminClient();
  const { data: role } = await admin
    .from("roles")
    .insert({ key: label.toLowerCase().replace(" ", "-"), label })
    .select("id")
    .single();
  const roleId = role?.id as string;

  await admin
    .from("role_permissions")
    .insert(keys.map(key => ({ role_id: roleId, permission_key: key })));

  return roleId;
}

/**
 * Starts looking at the application through a role, which is the one way to be
 * somebody narrower without a second account. The role needs `roles.read`, so
 * that the panel that starts the simulation survives it.
 */
async function lookThrough(page: Page, label: string) {
  await page.goto("/admin");
  await page.getByRole("button", { name: "Rôles" }).click();

  const panel = page.getByTestId("role-simulation");
  await panel.getByRole("button", { name: label }).click();
  await reloading(page, () =>
    panel.getByRole("button", { name: "Lancer la vue simulée" }).click(),
  );

  await expect(page.getByText(/Vue simulée/)).toBeVisible();
}

// Unconditionally: a view left running would follow the shared session into
// every scenario that comes after this one.
test.afterEach(async () => {
  await adminClient()
    .from("permission_simulations")
    .delete()
    .not("user_id", "is", null);
});

/**
 * The interface offers only what the account may do (full-suite only —
 * untagged).
 *
 * The role below may read every screen and write nothing, so every control on
 * them has to be gone. The database would have refused each of these writes
 * anyway — what is asserted here is that the reader is no longer invited to
 * attempt them.
 */
test("withholds the controls the account has no permission for", async ({
  page,
}) => {
  const admin = adminClient();
  const suffix = Date.now().toString(36);
  const label = `Lecteur ${suffix}`;
  const player = `Gate ${suffix}`;

  // Reading rights only, deliberately.
  const roleId = await seedRole(label, [
    "players.read",
    "boardgames.read",
    "games.read",
    "faq.read",
    "feedback.read",
    "roles.read",
  ]);

  const { data: seeded } = await admin
    .from("players")
    .insert({ name: player })
    .select("id")
    .single();
  const playerId = seeded?.id as string;

  try {
    await lookThrough(page, label);

    // Players: the row keeps the name and loses both controls, and the bar at
    // the bottom no longer offers to add one.
    await page.goto("/players");
    await expect(page.getByText(player)).toBeVisible();

    await expect(
      page.getByRole("button", { name: `Désactiver ${player}` }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: `Supprimer ${player}` }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "+ Ajouter un joueur" }),
    ).toHaveCount(0);

    // Boardgames and parties: the lists are readable, the ways to write are not.
    await page.goto("/boardgames");
    await expect(
      page.getByRole("link", { name: "+ Ajouter un jeu" }),
    ).toHaveCount(0);

    await page.goto("/games");
    await expect(
      page.getByRole("link", { name: "+ Nouvelle partie" }),
    ).toHaveCount(0);

    // Feedback: the box is still readable without the form to file into it.
    await page.goto("/feedback");
    await expect(page.getByRole("button", { name: "Envoyer" })).toHaveCount(0);

    // Back to being oneself, and the controls come back with the rights.
    await reloading(page, () =>
      page.getByRole("button", { name: "Quitter" }).click(),
    );

    await expect(page.getByText(/Vue simulée/)).toHaveCount(0);

    await page.goto("/players");
    await expect(
      page.getByRole("button", { name: `Désactiver ${player}` }),
    ).toBeVisible();
  } finally {
    await admin.from("players").delete().eq("id", playerId);
    await admin.from("roles").delete().eq("id", roleId);
  }
});

/**
 * Composing and handing out stop at what the account holds itself: the rest is
 * shown, greyed, with the reason above it.
 */
test("offers no permission and no role beyond what the account holds", async ({
  page,
}) => {
  const suffix = Date.now().toString(36);
  const own = `Intendant ${suffix}`;
  const richer = `Archiviste ${suffix}`;
  const roleIds = [
    await seedRole(own, [
      "roles.read",
      "roles.update",
      "roles.assign",
      "faq.read",
    ]),
    await seedRole(richer, ["games.delete"]),
  ];

  try {
    await lookThrough(page, own);
    await page.goto("/admin");
    await page.getByRole("button", { name: "Rôles" }).click();
    await page.getByRole("button", { name: `Modifier ${richer}` }).click();

    const editor = page.getByRole("dialog", { name: "Modifier le rôle" });
    const box = (key: string) =>
      editor.getByRole("checkbox", { name: key, exact: true });

    await expect(
      editor.getByText(/que des permissions que tu as toi-même/),
    ).toBeVisible();
    await expect(box("players.delete")).toBeDisabled();
    await expect(box("faq.read")).toBeEnabled();

    // Already in the role: it comes off, and back on while nothing is saved.
    await box("games.delete").uncheck();
    await box("games.delete").check();

    await page.goto("/admin");
    await page.getByRole("button", { name: "Comptes" }).click();

    await expect(
      page.getByText(/qu'un rôle dont tu as toutes les permissions/),
    ).toBeVisible();

    const picker = page.getByLabel(/^Rôle à attribuer à/).first();
    await expect(
      picker.getByRole("option", { name: richer, exact: true }),
    ).toBeDisabled();
    await expect(
      picker.getByRole("option", { name: own, exact: true }),
    ).toBeEnabled();
  } finally {
    await adminClient().from("roles").delete().in("id", roleIds);
  }
});
