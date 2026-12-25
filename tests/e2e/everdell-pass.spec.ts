import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  adminClient,
  boardgameId,
  EVERDELL_NAME,
  seedPlayers,
} from "./utils/supabase";

/** Holds a button down until it fires — a tap does nothing on it. */
async function hold(page: Page, button: Locator, until: Locator) {
  const box = await button.boundingBox();

  if (box === null) {
    throw new Error("the button has no box");
  }

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(until).toBeVisible();
  await page.mouse.up();
}

/**
 * An Everdell game at its first turn, seated in the order the players were
 * given. Straight through the admin client: what this test is about starts on
 * the play screen.
 */
async function seedGame(names: string[]): Promise<string> {
  const admin = adminClient();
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
      boardgame_id: await boardgameId(EVERDELL_NAME),
      status: "ongoing",
      round: 1,
      turn: 1,
      stage: 1,
      current_player_id: ids[0],
    })
    .select("id")
    .single();
  const gameId = game?.id as string;

  await admin.from("game_players").insert(
    ids.map((player_id, i) => ({
      game_id: gameId,
      player_id,
      seat_order: i,
    })),
  );

  return gameId;
}

/** The name of the player up, as the database has it. */
async function upNext(gameId: string): Promise<string | undefined> {
  const { data } = await adminClient()
    .from("games")
    .select("current:players!games_current_player_id_fkey(name)")
    .eq("id", gameId)
    .single();

  return (data?.current as { name?: string } | null)?.name;
}

/**
 * Everdell's « Passe » (full-suite only — untagged): a player who passes is out
 * for good, the others carry on counting their own turns, and the last one to
 * pass ends the game — straight to its points, with no second generation.
 */
test("takes passed players out, and the last pass stops the game", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(2);
  let gameId = "";

  try {
    gameId = await seedGame(names);
    await page.goto(`/games/${gameId}/play`);

    const pass = page.getByRole("button", { name: "Passe" });
    const next = page.getByRole("button", { name: "Tour suivant →" });
    // The header line, not the ribbon's mark of the same words.
    const progress = page
      .getByRole("paragraph")
      .filter({ hasText: /^Tour \d+$/ });

    // A lap counts each player's own turns: the second player is on their first.
    await expect(progress).toHaveText("Tour 1");
    await next.click();
    await expect.poll(() => upNext(gameId)).toBe(names[1]);
    await expect(progress).toHaveText("Tour 1");

    // The second player passes: the first is up again, on their second turn.
    await hold(page, pass, progress.filter({ hasText: "Tour 2" }));
    await expect.poll(() => upNext(gameId)).toBe(names[0]);

    // Nobody left to hand over to: the turn comes straight back.
    await next.click();
    await expect(progress).toHaveText("Tour 3");
    await expect.poll(() => upNext(gameId)).toBe(names[0]);

    // The last one in passes: the game stops, waiting for its points.
    await hold(page, pass, page.getByText("Scores à saisir", { exact: true }));
    await expect(next).toHaveCount(0);

    const { data: stopped } = await admin
      .from("games")
      .select("status, stage")
      .eq("id", gameId)
      .single();

    expect(stopped?.status).toBe("scoring");
    expect(stopped?.stage).toBe(1);
  } finally {
    if (gameId !== "") {
      await admin.from("games").delete().eq("id", gameId);
    }

    await admin.from("players").delete().in("name", names);
  }
});
