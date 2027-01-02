import { openScoreSheet } from "./utils/end-of-game";
import {
  expectClockHeld,
  expectClockRunning,
  takeStage,
} from "./utils/play-screen";
import { stagePoints } from "./utils/stage-prompt";
import { adminClient, seedPlayers } from "./utils/supabase";
import { expect, test } from "./utils/test";

const PLAYER_COUNT = 2;

/**
 * A game played on a calendar of manches (Wingspan, full-suite only —
 * untagged): each manche is closed by entering what its goal tile paid, and
 * what was entered along the way is already on the end-of-game sheet, as a line
 * nobody has to fill in again. Océanie is active, so the sheet also carries the
 * nectar line the extension adds.
 *
 * The calendar is seeded one lap per manche: the journey is about closing a
 * manche, not about sitting through the sixteen turns Wingspan really lasts.
 */
test("scores each manche's goal and carries the total to the sheet", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(PLAYER_COUNT);
  let gameId = "";

  try {
    gameId = await seedStageGame(admin, names, [
      { goalKey: "eggsInHabitat", goalParams: { habitat: "sea" } },
      { goalKey: "birdsInHabitat", goalParams: { habitat: "forest" } },
    ]);

    await page.goto(`/games/${gameId}/play`);

    // The manche's own goal is read out, so nobody has to remember which tile
    // was laid on it.
    await page.getByRole("button", { name: "Fin de la manche →" }).click();

    const first = page.getByRole("dialog", { name: "Points de la manche 1" });

    await expect(first.getByText("Objectif : Œufs dans Mer")).toBeVisible();

    // Writing the goal down is nobody's turn: the clock waits for it, instead
    // of charging the count to whoever closed the manche.
    await expectClockHeld(page);

    await stagePoints(first, names[0]).fill("4");
    await stagePoints(first, names[1]).fill("2");
    await first.getByRole("button", { name: "Manche suivante" }).click();

    // The table moved on: the next manche is up, with its own tile, announced
    // across the screen — and the announcement is taken before anything else
    // can be reached, since it is what starts the new manche's clock.
    await expect(page.getByText("Manche 2 · Tour 1")).toBeVisible();
    await takeStage(page);

    // And the clock goes again for the next player.
    await expectClockRunning(page);

    // Putting an earlier manche right holds it too, until the prompt is shut.
    await page.getByText("Corriger une manche").click();
    await page.getByRole("button", { name: /^Manche 1/ }).click();
    await expect(first).toBeVisible();
    await expectClockHeld(page);
    await first.getByRole("button", { name: "Annuler" }).click();
    await expectClockRunning(page);
    await page.getByText("Corriger une manche").click();

    // The last manche has no « suivante » to move on to, so its goal is noted
    // on its own, next to the invitation to end the game.
    await page.getByRole("button", { name: "Tour suivant" }).click();
    await page
      .getByRole("button", { name: "Noter l'objectif de la manche" })
      .click();

    const second = page.getByRole("dialog", {
      name: "Points de la manche 2",
    });

    await expect(
      second.getByText("Objectif : Oiseaux dans Forêt"),
    ).toBeVisible();

    await stagePoints(second, names[0]).fill("3");
    await stagePoints(second, names[1]).fill("5");
    await second.getByRole("button", { name: "Enregistrer" }).click();

    // Both manches went to the database, one row per player per manche.
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_stage_scores")
          .select("stage, player_id, points")
          .eq("game_id", gameId)
          .order("stage");

        return data ?? [];
      })
      .toHaveLength(4);

    // Nobody is left to play: the clock doesn't run on for the last seat.
    await expect(second).toBeHidden();
    await expectClockHeld(page);

    // The first manche was miscounted: the first seat really took 6, not 4.
    // The sheet only reads the goals back, so the manche itself is reopened —
    // the last one is there too, since it is noticed on the sheet, after.
    await page.getByText("Corriger une manche").click();
    await expect(page.getByRole("button", { name: /^Manche 2/ })).toBeVisible();
    await page.getByRole("button", { name: /^Manche 1/ }).click();

    const fix = page.getByRole("dialog", { name: "Points de la manche 1" });

    await expect(fix.getByText("Objectif : Œufs dans Mer")).toBeVisible();
    await stagePoints(fix, names[0]).fill("6");
    await fix.getByRole("button", { name: "Enregistrer" }).click();

    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_stage_scores")
          .select("points")
          .eq("game_id", gameId)
          .eq("stage", 1)
          .order("points");

        return (data ?? []).map(row => row.points);
      })
      .toEqual([2, 6]);

    // The sheet already knows what the manches paid — added up, and not asked
    // for a second time. Nectar is there too, because Océanie is on the table.
    await openScoreSheet(page, "Compter les points");

    const sheet = page.getByRole("dialog", { name: "Comptage des points" });
    const total = sheet.getByLabel(`Objectifs de manche — ${names[0]}`);

    await expect(total).toHaveValue("9");
    await expect(total).toHaveAttribute("readonly", "");
    await expect(
      sheet.getByLabel(`Objectifs de manche — ${names[1]}`),
    ).toHaveValue("7");
    await expect(sheet.getByLabel(`Nectar — ${names[0]}`)).toHaveValue("");

    // A slip spotted on the sheet itself is corrected from the sheet: the goal
    // line follows, and nothing already typed on it is lost.
    await sheet.getByLabel(`Nectar — ${names[0]}`).fill("3");

    // Tapping the locked line unfolds the manches it is corrected from.
    await sheet.getByLabel(`Objectifs de manche — ${names[1]}`).click();
    await expect(
      sheet.getByRole("button", { name: /^Manche 2/ }),
    ).toBeVisible();
    await sheet.getByRole("button", { name: /^Manche 2/ }).click();

    const late = page.getByRole("dialog", { name: "Points de la manche 2" });

    await stagePoints(late, names[1]).fill("4");
    await late.getByRole("button", { name: "Enregistrer" }).click();

    await expect(
      sheet.getByLabel(`Objectifs de manche — ${names[1]}`),
    ).toHaveValue("6");
    await expect(sheet.getByLabel(`Nectar — ${names[0]}`)).toHaveValue("3");
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_stage_scores")
          .select("points")
          .eq("game_id", gameId)
          .eq("stage", 2)
          .order("points");

        return (data ?? []).map(row => row.points);
      })
      .toEqual([3, 4]);
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", names);
  }
});

/**
 * A manche whose points were not written stays open (full-suite only —
 * untagged): moving on would leave its goal unpaid without a word.
 */
test("stays on a manche while its points are not written", async ({ page }) => {
  const admin = adminClient();
  const names = await seedPlayers(PLAYER_COUNT);
  let gameId = "";

  try {
    gameId = await seedStageGame(admin, names, [
      { goalKey: "eggsInHabitat", goalParams: { habitat: "sea" } },
      { goalKey: "birdsInHabitat", goalParams: { habitat: "forest" } },
    ]);

    const writes = "**/rest/v1/**game_stage_scores*";
    const close = page.getByRole("button", { name: "Fin de la manche →" });
    const points = page.getByRole("dialog", { name: "Points de la manche 1" });
    const next = points.getByRole("button", { name: "Manche suivante" });

    await page.goto(`/games/${gameId}/play`);
    await page.route(writes, route =>
      route.request().method() === "GET" ? route.continue() : route.abort(),
    );
    await close.click();
    await stagePoints(points, names[0]).fill("4");
    await next.click();
    await expect(
      page.getByText("Impossible d'enregistrer les points de la manche."),
    ).toBeVisible();
    await expect(close).toBeEnabled();
    await page.unroute(writes);

    await close.click();
    await stagePoints(points, names[0]).fill("4");
    await next.click();
    await expect(page.getByText("Manche 2 · Tour 1")).toBeVisible();
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_stage_scores")
          .select("points")
          .eq("game_id", gameId)
          .order("points");

        return (data ?? []).map(row => row.points);
      })
      .toEqual([0, 4]);
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", names);
  }
});

/**
 * The party was ended on another phone while the points were being typed
 * (full-suite only — untagged). The refusal met by an account that may not
 * touch a finished party is faked: the test's own account may.
 */
test("shows a party ended elsewhere when its points are refused", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(PLAYER_COUNT);
  let gameId = "";

  try {
    gameId = await seedStageGame(admin, names, [
      { goalKey: "eggsInHabitat", goalParams: { habitat: "sea" } },
      { goalKey: "birdsInHabitat", goalParams: { habitat: "forest" } },
    ]);

    const points = page.getByRole("dialog", { name: "Points de la manche 1" });

    await page.goto(`/games/${gameId}/play`);
    await page.getByRole("button", { name: "Fin de la manche →" }).click();
    await stagePoints(points, names[0]).fill("4");

    await page.route("**/rest/v1/**game_stage_scores*", route =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 403, json: { code: "42501", message: "" } })
        : route.continue(),
    );
    await points.getByRole("button", { name: "Manche suivante" }).click();

    // Refused though the party is still on, as a session that could not be
    // renewed is: the table stays where it is.
    const close = page.getByRole("button", { name: "Fin de la manche →" });

    await expect(
      page.getByText("Impossible d'enregistrer les points de la manche."),
    ).toBeVisible();
    await expect(close).toBeEnabled();

    await admin
      .from("games")
      .update({ status: "ended", ended_at: new Date().toISOString() })
      .eq("id", gameId);
    await close.click();
    await points.getByRole("button", { name: "Manche suivante" }).click();

    await expect(
      page.getByText("La partie avait déjà changé : cet appui n'a pas compté."),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Partie terminée !" }),
    ).toBeVisible();
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", names);
  }
});

/**
 * A manche laid with « Pas d'objectif » (Océanie, full-suite only — untagged):
 * it pays nobody, so closing it asks the table nothing at all — it records
 * everyone's zero and deals the next manche on the spot.
 */
test("closes a « pas d'objectif » manche without asking for a single point", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(PLAYER_COUNT);
  let gameId = "";

  try {
    gameId = await seedStageGame(admin, names, [
      { goalKey: "noGoal", goalParams: {} },
      { goalKey: "birdsInHabitat", goalParams: { habitat: "forest" } },
    ]);

    await page.goto(`/games/${gameId}/play`);

    await page.getByRole("button", { name: "Fin de la manche →" }).click();

    // No prompt at any point, and the table is already on the next manche.
    await expect(page.getByText("Manche 2 · Tour 1")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Nothing was scored on it, so there is nothing on it to correct either.
    await expect(page.getByText("Corriger une manche")).toHaveCount(0);

    // The manche was still recorded, at zero for everybody.
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_stage_scores")
          .select("stage, points")
          .eq("game_id", gameId)
          .eq("stage", 1);

        return (data ?? []).map(s => s.points);
      })
      .toEqual([0, 0]);
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", names);
  }
});

/**
 * A two-manche Wingspan with Océanie, one lap each, sat down at the last turn
 * of manche 1 — so the button that closes it is the first thing on screen, and
 * the journey is about closing a manche rather than sitting through the sixteen
 * turns the game really lasts.
 */
async function seedStageGame(
  admin: ReturnType<typeof adminClient>,
  names: string[],
  tiles: Array<{ goalKey: string; goalParams: Record<string, string> }>,
): Promise<string> {
  const { data: seeded } = await admin
    .from("players")
    .select("id, name")
    .in("name", names);
  const ids = names.map(
    n => (seeded ?? []).find(p => p.name === n)?.id as string,
  );

  const { data: boardgame } = await admin
    .from("boardgames")
    .select("id")
    .eq("name", "Wingspan")
    .single();
  const { data: extension } = await admin
    .from("extensions")
    .select("id")
    .eq("name", "Wingspan - Océanie")
    .single();

  const { data: game } = await admin
    .from("games")
    .insert({
      boardgame_id: boardgame?.id as string,
      status: "ongoing",
      round: 1,
      turn: 2,
      stage: 1,
      current_player_id: ids[1],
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
  await admin.from("game_extensions").insert({
    game_id: gameId,
    extension_id: extension?.id as string,
  });
  await admin.from("game_stages").insert(
    tiles.map((tile, i) => ({
      game_id: gameId,
      stage: i + 1,
      goal_key: tile.goalKey,
      goal_params: tile.goalParams,
      turns: 1,
    })),
  );

  return gameId;
}
