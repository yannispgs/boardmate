import { draftKeys, eraseResumed, resumedNotice } from "./utils/draft";
import { confirmCreate, funnelToRecap } from "./utils/funnel";
import {
  adminClient,
  dropSeeded,
  playerIds,
  seedBoardgame,
  seedParty,
  seedPlayers,
} from "./utils/supabase";
import { expect, type Page, test } from "./utils/test";

/**
 * A party being typed survives a reload (full-suite only — untagged): a past
 * party, the corrections of a finished one, and the new-party funnel. Each
 * scenario plays on a throwaway game, so no real game's sheet can move under it.
 */

const DATE = "2026-11-02";
const LOST_PLAYERS =
  "Ces champs n'existent plus et n'ont pas été repris : Joueurs.";

/** What a scenario is given: its game, its players, and how to name them. */
interface DraftTable {
  admin: ReturnType<typeof adminClient>;
  game: { id: string; name: string };
  players: string[];
  idOf: (name: string) => string;
}

/** Seeds a game and `count` players, plays `play`, then clears it all away. */
async function atDraftTable(
  count: number,
  play: (table: DraftTable) => Promise<void>,
): Promise<void> {
  const admin = adminClient();
  const players = await seedPlayers(count);
  const name = `E2E Brouillon ${Date.now().toString(36)}`;
  let bgId: string | null = null;

  try {
    bgId = await seedBoardgame(admin, {
      name,
      minPlayers: 2,
      isTimed: false,
      scoring: {
        timing: "final",
        entry: "total",
        winCondition: { type: "highest" },
      },
    });
    const idOf = await playerIds(players);

    await play({ admin, game: { id: bgId, name }, players, idOf });
  } finally {
    // The parties the scenario saved itself go with their game's.
    const { data } = await admin
      .from("games")
      .select("id")
      .eq("boardgame_id", bgId ?? "");

    await dropSeeded(admin, {
      games: (data ?? []).map(row => row.id as string),
      boardgames: [bgId],
      playerNames: players,
    });
  }
}

/** Every seat of every party of one game, by player id. */
async function seatsOf(bgId: string) {
  const { data } = await adminClient()
    .from("games")
    .select("ended_at, game_players(player_id, score, is_winner)")
    .eq("boardgame_id", bgId);

  return (data ?? []).map(party => ({
    endedAt: party.ended_at as string | null,
    seats: Object.fromEntries(
      (party.game_players ?? []).map(s => [
        s.player_id,
        [s.score, s.is_winner],
      ]),
    ),
  }));
}

async function deactivate(playerId: string): Promise<void> {
  const { error } = await adminClient()
    .from("players")
    .update({ is_active: false })
    .eq("id", playerId);

  expect(error).toBeNull();
}

/** The past-party form, its game picked and `players` seated. */
async function startPastParty(page: Page, game: string, players: string[]) {
  await page.goto("/games/finished");
  await page.getByRole("button", { name: game, exact: true }).click();

  for (const name of players) {
    await page.getByRole("button", { name, exact: true }).click();
  }
}

/** A player picked in the funnel: a game without turns ticks, never numbers. */
const picked = (page: Page, name: string) =>
  page.getByRole("button", { name: `${name} ✓`, exact: true });

const score = (page: Page, name: string) =>
  page.getByRole("spinbutton", { name });

const save = (page: Page) =>
  page.getByRole("button", { name: "Enregistrer la partie" });

test("resumes a half-filled past party, and saves it", async ({ page }) => {
  await atDraftTable(2, async ({ game, players, idOf }) => {
    const [first = "", second = ""] = players;

    await startPastParty(page, game.name, players);
    await page.getByLabel("Date de fin").fill(DATE);
    await score(page, first).fill("10");
    await expect(resumedNotice(page)).toHaveCount(0);

    await page.reload();

    await expect(resumedNotice(page)).toBeVisible();
    await expect(page.getByLabel("Date de fin")).toHaveValue(DATE);
    await expect(score(page, first)).toHaveValue("10");
    await expect(score(page, second)).toHaveValue("");

    await score(page, second).fill("8");
    await save(page).click();

    await expect(page).toHaveURL(/\/games$/);
    expect(await draftKeys(page)).toEqual([]);

    const [party] = await seatsOf(game.id);

    expect(party?.endedAt?.startsWith(DATE)).toBe(true);
    expect(party?.seats).toEqual({
      [idOf(first)]: [10, true],
      [idOf(second)]: [8, false],
    });
  });
});

test("keeps the day a past party was started on, past midnight", async ({
  page,
}) => {
  await atDraftTable(2, async ({ game, players }) => {
    const [first = ""] = players;
    const day = page.getByLabel("Date de fin");

    await page.clock.setFixedTime(new Date("2026-03-10T12:00:00Z"));
    await startPastParty(page, game.name, players);
    await score(page, first).fill("10");
    await expect(day).toHaveValue("2026-03-10");

    await page.clock.setFixedTime(new Date("2026-03-11T11:00:00Z"));
    await page.reload();

    await expect(score(page, first)).toHaveValue("10");
    await expect(day).toHaveValue("2026-03-10");
    await expect(page.getByText(/ont changé depuis/)).toHaveCount(0);
  });
});

test("keeps the others when a resumed player is gone", async ({ page }) => {
  await atDraftTable(3, async ({ game, players, idOf }) => {
    const [first = "", second = "", third = ""] = players;

    await startPastParty(page, game.name, players);
    await score(page, first).fill("10");
    await score(page, second).fill("8");
    await score(page, third).fill("12");
    await deactivate(idOf(third));

    await page.reload();

    await expect(page.getByText(LOST_PLAYERS)).toBeVisible();
    await expect(score(page, first)).toHaveValue("10");
    await expect(score(page, second)).toHaveValue("8");
    await expect(score(page, third)).toHaveCount(0);

    await save(page).click();
    await expect(page).toHaveURL(/\/games$/);

    const [party] = await seatsOf(game.id);

    expect(party?.seats).toEqual({
      [idOf(first)]: [10, true],
      [idOf(second)]: [8, false],
    });
  });
});

test("resumes the funnel at the players step, until the party is created", async ({
  page,
}) => {
  await atDraftTable(2, async ({ game, players }) => {
    const [first = "", second = ""] = players;
    await page.goto("/games/new");
    await page.getByRole("button", { name: game.name, exact: true }).click();
    await page
      .getByRole("button", { name: "Sans configuration", exact: true })
      .click();
    await page.getByRole("button", { name: second, exact: true }).click();
    await page.getByRole("button", { name: first, exact: true }).click();

    await page.reload();

    await expect(resumedNotice(page)).toBeVisible();
    await expect(picked(page, first)).toBeVisible();
    await expect(picked(page, second)).toBeVisible();
    // The picked ones head the list, in the order they were tapped.
    await expect(page.getByRole("main").getByRole("listitem")).toContainText([
      second,
      first,
    ]);

    await page.getByRole("button", { name: "Continuer →" }).click();
    const create = page.getByRole("button", {
      name: "Créer la partie",
      exact: true,
    });
    await expect(create).toBeVisible();

    await page.reload();

    await expect(create).toBeVisible();
    await create.click();
    await confirmCreate(page);

    expect(await draftKeys(page)).toEqual([]);

    await page.goto("/games/new");
    await expect(
      page.getByRole("button", { name: game.name, exact: true }),
    ).toBeVisible();
    await expect(resumedNotice(page)).toHaveCount(0);
  });
});

test("resumes the extension and the attribute chosen on the recap", async ({
  page,
}) => {
  const players = await seedPlayers(3);
  let gameId = "";

  try {
    const marins = page.getByRole("checkbox", { name: "Catan - Marins" });
    const islands = page.getByRole("radio", { name: /Les quatre îles/ });
    const harbor = page.getByRole("checkbox", { name: /Maître du port/ });

    await funnelToRecap(page, players);
    await marins.check();
    await islands.check();
    await harbor.check();

    await page.reload();

    await expect(resumedNotice(page)).toBeVisible();
    await expect(marins).toBeChecked();
    await expect(islands).toBeChecked();
    await expect(harbor).toBeChecked();

    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmCreate(page);

    const { data } = await adminClient()
      .from("games")
      .select("config_values, game_extensions(scenario_id)")
      .eq("id", gameId)
      .single();

    expect(data?.config_values).toMatchObject({ harborMaster: true });
    expect(data?.game_extensions).toEqual([
      { scenario_id: expect.any(String) },
    ]);
  } finally {
    await dropSeeded(adminClient(), {
      games: [gameId || null],
      playerNames: players,
    });
  }
});

test("goes back to the players when the resumed table lost one", async ({
  page,
}) => {
  await atDraftTable(2, async ({ game, players, idOf }) => {
    const [first = "", second = ""] = players;

    await page.goto("/games/new");
    await page.getByRole("button", { name: game.name, exact: true }).click();
    await page
      .getByRole("button", { name: "Sans configuration", exact: true })
      .click();

    for (const name of players) {
      await page.getByRole("button", { name, exact: true }).click();
    }

    await page.getByRole("button", { name: "Continuer →" }).click();
    await expect(
      page.getByRole("button", { name: "Créer la partie", exact: true }),
    ).toBeVisible();
    await deactivate(idOf(second));

    await page.reload();

    await expect(page.getByText(LOST_PLAYERS)).toBeVisible();
    await expect(picked(page, first)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continuer →" }),
    ).toBeDisabled();

    // Erased, the funnel starts over.
    await eraseResumed(page);

    await expect(
      page.getByRole("button", { name: game.name, exact: true }),
    ).toBeVisible();
    expect(await draftKeys(page)).toEqual([]);
  });
});

test("resumes a score correction and a time correction", async ({ page }) => {
  await atDraftTable(2, async ({ admin, game, players, idOf }) => {
    const [first = "", second = ""] = players;
    const party = await seedParty(admin, game.id, [
      { playerId: idOf(first), score: 10, isWinner: true },
      { playerId: idOf(second), score: 5 },
    ]);
    const scores = page.getByTestId("score-correction");
    const time = page.getByTestId("time-correction");
    const submit = (form: typeof scores) =>
      form.getByRole("button", { name: "Enregistrer la correction" });

    async function correctScores() {
      await page.goto(`/games/${party}/play`);
      await page.getByRole("button", { name: "Voir le score final" }).click();
      await page.getByRole("button", { name: "Corriger les scores" }).click();
    }

    async function correctTime() {
      await page.goto(`/games/${party}/play`);
      await page
        .getByRole("button", { name: "Corriger la date ou la durée" })
        .click();
    }

    await correctScores();
    await scores.getByLabel(second, { exact: true }).fill("12");
    await correctTime();
    await time.getByLabel("Début de la partie").fill(`${DATE}T20:30`);

    // Each correction comes back where it was typed.
    await correctScores();
    await expect(resumedNotice(page)).toBeVisible();
    await expect(scores.getByLabel(first, { exact: true })).toHaveValue("10");
    await expect(scores.getByLabel(second, { exact: true })).toHaveValue("12");

    await submit(scores).click();
    await expect(scores).toHaveCount(0);

    await correctTime();
    await expect(resumedNotice(page)).toBeVisible();
    await expect(time.getByLabel("Début de la partie")).toHaveValue(
      `${DATE}T20:30`,
    );

    // « Annuler » is not leaving: nothing comes back after it.
    await time.getByRole("button", { name: "Annuler", exact: true }).click();
    expect(await draftKeys(page)).toEqual([]);

    const [saved] = await seatsOf(game.id);

    expect(saved?.seats).toEqual({
      [idOf(first)]: [10, false],
      [idOf(second)]: [12, true],
    });
  });
});
