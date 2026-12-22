import { expect, test } from "@playwright/test";
import { openScoreSheet } from "./utils/end-of-game";
import {
  adminClient,
  boardgameId,
  seedPlayers,
  TERRAFORMING_MARS_NAME,
} from "./utils/supabase";

const PLAYER_COUNT = 3;

/**
 * The milestones handed out during a Terraforming Mars game (full-suite only —
 * untagged): the left-edge panel gives one to a player, the claim survives a
 * reload because it went to the database, and taking the last one closes the
 * ones nobody took.
 */
test("gives out milestones from the game's left panel", async ({ page }) => {
  const admin = adminClient();
  const names = await seedPlayers(PLAYER_COUNT);
  let gameId = "";

  try {
    const { data: seeded } = await admin
      .from("players")
      .select("id, name")
      .in("name", names);
    const ids = names.map(
      n => (seeded ?? []).find(p => p.name === n)?.id as string,
    );

    const { data: game } = await admin
      .from("games")
      .insert({
        boardgame_id: await boardgameId(TERRAFORMING_MARS_NAME),
        status: "ongoing",
        round: 1,
        turn: 1,
        stage: 2,
        current_player_id: ids[0],
      })
      .select("id")
      .single();
    gameId = game?.id as string;

    await admin.from("game_players").insert(
      ids.map((player_id, i) => ({
        game_id: gameId,
        player_id,
        seat_order: i,
      })),
    );

    await page.goto(`/games/${gameId}/play`);
    await page.getByRole("button", { name: "Ouvrir les jalons" }).click();

    const panel = page.getByRole("dialog", { name: "Jalons" });

    await expect(panel).toBeVisible();
    const terraformeur = panel.getByRole("listitem").filter({
      hasText: "Terraformeur",
    });

    await expect(terraformeur).toBeVisible();
    await expect(terraformeur.getByText("NT d'au moins 35")).toBeVisible();
    await expect(panel.getByText("Encore 3 jalons à prendre")).toBeVisible();

    // The milestone is announced out loud, then named on its own picker.

    await panel
      .getByLabel("Preneur — Terraformeur")
      .selectOption({ label: names[0] });

    await expect(terraformeur.getByText("+5")).toBeVisible();
    await expect(panel.getByText("Encore 2 jalons à prendre")).toBeVisible();

    // The claim is stamped with the generation the game was in, not the lap.
    // Polled, because the panel shows the milestone taken before the write
    // lands — that is the point of it, and the row arrives a moment later.
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_milestones")
          .select("milestone_key, player_id, stage")
          .eq("game_id", gameId);

        return data ?? [];
      })
      .toEqual([
        { milestone_key: "terraformeur", player_id: ids[0], stage: 2 },
      ]);

    // Taking the last two closes the ones nobody took: the board only ever
    // gives out three, so the two left over can no longer be named.
    await panel.getByLabel("Preneur — Maire").selectOption({ label: names[1] });
    await panel
      .getByLabel("Preneur — Jardinier")
      .selectOption({ label: names[2] });

    await expect(panel.getByText("Les 3 jalons ont été pris.")).toBeVisible();
    await expect(panel.getByLabel("Preneur — Bâtisseur")).toBeDisabled();
    await expect(panel.getByLabel("Preneur — Planificateur")).toBeDisabled();

    // It went to the database, not just to the screen: a reload finds it.
    // The screen says all three are taken before the last write lands, so
    // the reload waits for the rows — reloading sooner cancels a claim still
    // on its way (its insert waits on a read of the generation first), and the
    // reopened panel would rightly be one short.
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_milestones")
          .select("milestone_key, player_id")
          .eq("game_id", gameId)
          .order("milestone_key");

        return data ?? [];
      })
      .toEqual([
        { milestone_key: "jardinier", player_id: ids[2] },
        { milestone_key: "maire", player_id: ids[1] },
        { milestone_key: "terraformeur", player_id: ids[0] },
      ]);

    await page.reload();
    await page.getByRole("button", { name: "Ouvrir les jalons" }).click();

    const reopened = page.getByRole("dialog", { name: "Jalons" });

    await expect(reopened.getByLabel("Preneur — Terraformeur")).toHaveValue(
      ids[0],
    );
    await expect(reopened.getByLabel("Preneur — Maire")).toHaveValue(ids[1]);
    await expect(reopened.getByLabel("Preneur — Jardinier")).toHaveValue(
      ids[2],
    );

    // Given to the wrong player, it goes back to nobody on the same picker.
    await reopened
      .getByLabel("Preneur — Terraformeur")
      .selectOption({ label: "— Personne —" });

    await expect(reopened.getByText("Encore un jalon à prendre")).toBeVisible();

    // Misheard at the table, a claim is moved to the right player in one go —
    // the milestone stays taken, it just changes hands.
    await reopened
      .getByLabel("Preneur — Maire")
      .selectOption({ label: names[0] });

    await expect(reopened.getByLabel("Preneur — Maire")).toHaveValue(ids[0]);
    await expect(reopened.getByText("Encore un jalon à prendre")).toBeVisible();

    await reopened.getByRole("button", { name: "Fermer" }).click();

    // What was tracked during the game is already on the scoresheet — filled
    // in, and editable like every other cell.
    await openScoreSheet(page, "Compter les points");

    const sheet = page.getByRole("dialog", { name: "Comptage des points" });

    await expect(sheet.getByLabel(`Jalons — ${names[0]}`)).toHaveValue("5");
    await expect(sheet.getByLabel(`Jalons — ${names[2]}`)).toHaveValue("5");
    await expect(sheet.getByLabel(`Jalons — ${names[1]}`)).toHaveValue("");

    await sheet.getByLabel(`Jalons — ${names[0]}`).fill("10");

    await expect(sheet.getByLabel(`Jalons — ${names[0]}`)).toHaveValue("10");
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", names);
  }
});
