import { expect, test } from "@playwright/test";

import { backToGames, leaveScoreSheet } from "./utils/end-of-game";
import { adminClient, dropSeeded, seedPlayers } from "./utils/supabase";

/**
 * Fixed-length end condition (full-suite only — untagged): a game with a round
 * limit ends automatically on the last seat of the last round, handing over to
 * its scoring. Uses a seeded 1-round category game so the whole run is quick.
 */
test("ends automatically after the last round, then scores", async ({
  page,
}) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const gameName = `E2E Fixed ${Date.now().toString(36)}`;
  let boardgameId: string | null = null;
  let gameId: string | null = null;

  try {
    const { data } = await admin
      .from("boardgames")
      .insert({
        name: gameName,
        min_players: 2,
        max_players: 4,
        round_limit: 1,
        scoring: {
          timing: "final",
          entry: "categories",
          winCondition: { type: "highest" },
          sheet: [{ key: "pts", label: "Points" }],
        },
      })
      .select("id")
      .single();
    boardgameId = data?.id ?? null;

    await page.goto("/games/new");
    await page.getByRole("button", { name: gameName, exact: true }).click();
    await page
      .getByRole("button", { name: "Sans configuration", exact: true })
      .click();
    for (const name of players) {
      await page.getByRole("button", { name, exact: true }).click();
    }
    await page.getByRole("button", { name: "Continuer →" }).click();
    await page.getByRole("button", { name: "Lancer la partie" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Lancer", exact: true })
      .click();
    await expect(page).toHaveURL(/\/games\/[0-9a-f-]+\/play$/);
    gameId = page.url().match(/games\/([0-9a-f-]+)\/play/)?.[1] ?? null;

    // The round budget is shown, and the game can't be scored yet.
    await expect(page.getByText("Tour 1 / 1")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Compter les points" }),
    ).toHaveCount(0);

    // Player 1 hands over to the last player.
    await page.getByRole("button", { name: "Tour suivant →" }).click();

    // Player 2 is the final turn: no more advancing — end the game to score.
    await expect(page.getByText(/Dernier tour/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Tour suivant →" }),
    ).toHaveCount(0);
    // The turn ribbon stops here: an end flag caps it after the last player.
    await expect(
      page.getByRole("img", { name: "Fin de la partie" }),
    ).toBeVisible();
    // The countdown is still here — the last turn is being played.
    await expect(
      page.getByRole("button", { name: "Ajouter du temps" }),
    ).toBeVisible();

    // Every turn lasts the same here: one length to set, nothing per round —
    // and the button under the disc says so.
    const settings = page.getByRole("button", { name: "Réglages du minuteur" });

    await expect(settings).toHaveText(/1:00 par tour/);
    await settings.click();

    const sheet = page.getByRole("dialog", { name: "Réglages du minuteur" });

    await expect(sheet.getByLabel("Durée d'un tour")).toHaveValue("60");
    await expect(sheet.getByLabel("Plafond")).toHaveCount(0);
    await expect(sheet.getByLabel("Ajout par manche")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Annuler" }).click();

    await page.getByRole("button", { name: "Compter les points" }).click();
    // Opening the score form takes the timer's place.
    await expect(
      page.getByRole("button", { name: "Ajouter du temps" }),
    ).toHaveCount(0);
    // Longer than the shortest pause the clock tallies: filling in the sheet is
    // not a pause the table took.
    const opened = Date.now();

    await expect
      .poll(() => Date.now() - opened, { timeout: 8000 })
      .toBeGreaterThanOrEqual(5500);
    await page.getByLabel(`Points — ${players[0]}`).fill("5");
    await page.getByLabel(`Points — ${players[1]}`).fill("2");
    await page.getByRole("button", { name: "Total final" }).click();

    await page.getByRole("button", { name: "Afficher" }).click();
    await page.getByRole("button", { name: "Suivant" }).click();
    await page.getByRole("button", { name: "Voir les scores" }).click();
    await leaveScoreSheet(page);

    // No « Tour suivant » closed the last turn: ending the game did, on the
    // player who was up, and neither the sheet nor its wait counts against it.
    const { data: turns } = await admin
      .from("game_turns")
      .select("turn_no, duration_s, pause_count, pause_duration_s")
      .eq("game_id", gameId ?? "")
      .order("turn_no");

    expect(turns?.map(t => t.turn_no)).toEqual([1, 2]);
    expect(turns?.[1]?.pause_count).toBe(0);
    expect(turns?.[1]?.pause_duration_s).toBe(0);
    expect(turns?.[1]?.duration_s).toBeLessThan(5);

    await backToGames(page);
  } finally {
    await dropSeeded(admin, {
      games: [gameId],
      boardgames: [boardgameId],
      playerNames: players,
    });
  }
});

/**
 * A tour count per number of players overrides the single one: this game runs
 * 3 tours, but 1 at two players — and two are at the table.
 */
test("plays the tour count set for the number of players", async ({ page }) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const gameName = `E2E Fixed by table ${Date.now().toString(36)}`;
  let boardgameId: string | null = null;
  let gameId: string | null = null;

  try {
    const { data } = await admin
      .from("boardgames")
      .insert({
        name: gameName,
        min_players: 2,
        max_players: 4,
        round_limit: 3,
        round_limit_by_players: { "2": 1 },
      })
      .select("id")
      .single();
    boardgameId = data?.id ?? null;

    await page.goto("/games/new");
    await page.getByRole("button", { name: gameName, exact: true }).click();
    await page
      .getByRole("button", { name: "Sans configuration", exact: true })
      .click();
    for (const name of players) {
      await page.getByRole("button", { name, exact: true }).click();
    }
    await page.getByRole("button", { name: "Continuer →" }).click();
    await page.getByRole("button", { name: "Lancer la partie" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Lancer", exact: true })
      .click();
    await expect(page).toHaveURL(/\/games\/[0-9a-f-]+\/play$/);
    gameId = page.url().match(/games\/([0-9a-f-]+)\/play/)?.[1] ?? null;

    await expect(page.getByText("Tour 1 / 1")).toBeVisible();
    await page.getByRole("button", { name: "Tour suivant →" }).click();
    await expect(page.getByText(/Dernier tour/)).toBeVisible();
    // The ribbon's end flag falls on that count too.
    await expect(
      page.getByRole("img", { name: "Fin de la partie" }),
    ).toBeVisible();
  } finally {
    await dropSeeded(admin, {
      games: [gameId],
      boardgames: [boardgameId],
      playerNames: players,
    });
  }
});
