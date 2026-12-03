import { expect, test } from "@playwright/test";

import { createPlayerThroughUi } from "./utils/players";
import { adminClient } from "./utils/supabase";

/**
 * Player lifecycle through the UI: create (with the "can't delete later"
 * confirmation), deactivate — which moves the player into the collapsed
 * "Désactivés" disclosure — then reactivate. Reuses the shared session.
 */
test("creates, deactivates and reactivates a player", {
  tag: "@critical",
}, async ({ page }) => {
  // Keep within the 20-char player-name limit (base36 timestamp stays short).
  const name = `E2E ${Date.now().toString(36)}`;

  // Create the player (confirmation modal appears first); it lands in the
  // active list with a deactivate (eye-off) control.
  const deactivate = await createPlayerThroughUi(page, name);

  // Never played → deactivation is immediate (no confirmation).
  await deactivate.click();
  await expect(deactivate).toHaveCount(0);

  // It now sits behind the collapsed "Désactivés" disclosure.
  const reactivate = page.getByRole("button", { name: `Réactiver ${name}` });
  await expect(reactivate).toBeHidden();
  await page.getByText(/Désactivés ·/).click();
  await expect(reactivate).toBeVisible();

  // Reactivate → back among the active players.
  await reactivate.click();
  await expect(
    page.getByRole("button", { name: `Désactiver ${name}` }),
  ).toBeVisible();

  // Clean up: never-played player is safely deletable.
  await adminClient().from("players").delete().eq("name", name);
});

/**
 * Renaming in place: the pencil turns the name into a field, a name already
 * taken is refused (case aside), and the new one is what the database keeps.
 */
test("renames a player in place, refusing a name already taken", async ({
  page,
}) => {
  const stamp = Date.now().toString(36);
  const name = `E2E ${stamp}`;
  const other = `E2E b${stamp}`;
  const renamed = `E2E r${stamp}`;
  const admin = adminClient();

  try {
    await admin.from("players").insert({ name: other });
    await createPlayerThroughUi(page, name);

    await page.getByRole("button", { name: `Renommer ${name}` }).click();

    const field = page.getByLabel(`Nouveau nom de ${name}`);

    await expect(field).toBeFocused();

    // Taken, whatever the case: refused, and the field stays open.
    await field.fill(other.toUpperCase());
    await page.getByRole("button", { name: "Enregistrer le nom" }).click();
    await expect(page.getByText("Ce nom est déjà pris.")).toBeVisible();

    // Escape drops the change.
    await field.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: `Renommer ${name}` }),
    ).toBeVisible();

    // The name comes selected: typing replaces it.
    await page.getByRole("button", { name: `Renommer ${name}` }).click();
    await page.keyboard.type(renamed);
    await expect(page.getByLabel(`Nouveau nom de ${name}`)).toHaveValue(
      renamed,
    );
    await page.keyboard.press("Enter");

    await expect(
      page.getByRole("button", { name: `Renommer ${renamed}` }),
    ).toBeVisible();
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("players")
          .select("name")
          .eq("name", renamed);

        return data?.length;
      })
      .toBe(1);
  } finally {
    await admin.from("players").delete().in("name", [name, other, renamed]);
  }
});
