import { expect, type Page, test } from "@playwright/test";
import {
  adminClient,
  dropSeeded,
  playerIds,
  seedBoardgame,
  seedParty,
  seedPlayers,
} from "./utils/supabase";

/**
 * Correcting a finished party's date and length from its end screen (full-suite
 * only — untagged).
 *
 * A turn left running while the table went for dinner is put back turn by
 * turn, or the whole party brought to the length it really had, every turn
 * following in proportion. The date moves the party whole, its end with it. A
 * party added after the fact recorded no turn: only its date is offered.
 */

async function lengthsOf(gameId: string): Promise<number[]> {
  const { data } = await adminClient()
    .from("game_turns")
    .select("duration_s")
    .eq("game_id", gameId)
    .order("turn_no");

  return (data ?? []).map(t => t.duration_s);
}

async function datesOf(gameId: string) {
  const { data } = await adminClient()
    .from("games")
    .select("started_at, ended_at")
    .eq("id", gameId)
    .single();

  return {
    startedAt: new Date(data?.started_at ?? "").toISOString(),
    lengthMs:
      new Date(data?.ended_at ?? "").getTime() -
      new Date(data?.started_at ?? "").getTime(),
  };
}

async function openCorrection(page: Page) {
  await page
    .getByRole("button", { name: "Corriger la date ou la durée" })
    .click();
  const form = page.getByTestId("time-correction");
  await expect(form).toBeVisible();

  return form;
}

test("corrects a party's turns, its total and its date", async ({ page }) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const games: string[] = [];
  let bgId: string | null = null;

  try {
    bgId = await seedBoardgame(admin, {
      name: `Durée ${Date.now().toString(36)}`,
      minPlayers: 2,
      scoring: {
        timing: "final",
        entry: "total",
        winCondition: { type: "highest" },
      },
    });
    const idOf = await playerIds(players);
    const party = await seedParty(admin, bgId, [
      { playerId: idOf(players[0] ?? ""), score: 10, isWinner: true },
      { playerId: idOf(players[1] ?? ""), score: 5 },
    ]);
    games.push(party);
    await admin
      .from("games")
      .update({
        started_at: "2026-12-20T19:00:00.000Z",
        ended_at: "2026-12-20T21:00:00.000Z",
      })
      .eq("id", party);
    // The second turn was left running through dinner.
    await admin.from("game_turns").insert(
      [60, 3600, 90].map((durationS, i) => ({
        game_id: party,
        player_id: idOf(players[i % 2] ?? ""),
        round: Math.floor(i / 2) + 1,
        turn_no: i + 1,
        duration_s: durationS,
      })),
    );

    await page.goto(`/games/${party}/play`);

    // Turn by turn: the forgotten turn is the one marked.
    let form = await openCorrection(page);
    await form.getByRole("button", { name: "Tour par tour" }).click();
    const longest = form
      .getByRole("listitem")
      .filter({ hasText: "le plus long" });
    await expect(longest).toHaveCount(1);
    await expect(longest).toContainText(`Tour 1 · ${players[1]}`);
    await longest.getByRole("textbox").fill("2:00");
    await form
      .getByRole("button", { name: "Enregistrer la correction" })
      .click();
    await expect(page.getByTestId("time-correction")).toHaveCount(0);
    await expect.poll(() => lengthsOf(party)).toEqual([60, 120, 90]);

    // The total: every turn follows in proportion.
    form = await openCorrection(page);
    const total = form.getByRole("textbox", { name: "Temps de jeu" });
    await expect(total).toHaveValue("4:30");
    await total.fill("9:75");
    await expect(form.getByText("Durée attendue sous la forme")).toBeVisible();
    await expect(
      form.getByRole("button", { name: "Enregistrer la correction" }),
    ).toBeDisabled();
    await total.fill("9:00");
    await form
      .getByRole("button", { name: "Enregistrer la correction" })
      .click();
    await expect.poll(() => lengthsOf(party)).toEqual([120, 240, 180]);

    // The date: the party moves whole, its length kept.
    const before = await datesOf(party);
    form = await openCorrection(page);
    await form.getByLabel("Début de la partie").fill("2026-11-02T20:30");
    await form
      .getByRole("button", { name: "Enregistrer la correction" })
      .click();
    const moved = await page.evaluate(() =>
      new Date("2026-11-02T20:30").toISOString(),
    );
    await expect
      .poll(() => datesOf(party))
      .toEqual({ startedAt: moved, lengthMs: before.lengthMs });
    await expect.poll(() => lengthsOf(party)).toEqual([120, 240, 180]);
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

test("offers only the date on a party added after the fact", async ({
  page,
}) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const games: string[] = [];
  let bgId: string | null = null;

  try {
    bgId = await seedBoardgame(admin, {
      name: `Sans tours ${Date.now().toString(36)}`,
      minPlayers: 2,
      scoring: {
        timing: "final",
        entry: "total",
        winCondition: { type: "highest" },
      },
    });
    const idOf = await playerIds(players);
    const party = await seedParty(admin, bgId, [
      { playerId: idOf(players[0] ?? ""), score: 10, isWinner: true },
      { playerId: idOf(players[1] ?? ""), score: 5 },
    ]);
    games.push(party);

    await page.goto(`/games/${party}/play`);
    const form = await openCorrection(page);

    await expect(form.getByLabel("Début de la partie")).toBeVisible();
    await expect(
      form.getByRole("heading", { name: "Durée", exact: true }),
    ).toHaveCount(0);
    // Nothing changed yet: nothing to save.
    await expect(
      form.getByRole("button", { name: "Enregistrer la correction" }),
    ).toBeDisabled();
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});
