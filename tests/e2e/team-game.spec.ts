import { expect, type Page, test } from "@playwright/test";

import { confirmCreate, funnelToRecap } from "./utils/funnel";
import {
  adminClient,
  dropSeeded,
  playerIds,
  seedBoardgame,
  seedParty,
  seedPlayers,
} from "./utils/supabase";

/**
 * Launching a party in teams (full-suite only — untagged). The game is a
 * throwaway one played two against two at four, the teams seated turn about —
 * Symbiose's format — so no real game's sheet can move under the test.
 */

const TEAM_FORMATS = [{ players: 4, teams: 2, alternateSeats: true }];

async function seedTeamGame(): Promise<{ id: string; name: string }> {
  const name = `E2E Équipes ${Date.now().toString(36)}`;
  const id = await seedBoardgame(adminClient(), {
    name,
    minPlayers: 3,
    maxPlayers: 5,
    scoring: {
      timing: "final",
      entry: "total",
      winCondition: { type: "highest" },
    },
    teamFormats: TEAM_FORMATS,
  });

  return { id, name };
}

/** The recap's seat order, as it reads: « 1. A · 2. B · … ». */
function seatOrder(page: Page) {
  return page.getByRole("definition").filter({ hasText: /^1\. / });
}

function seatsText(names: readonly string[]): string {
  return names.map((n, i) => `${i + 1}. ${n}`).join(" · ");
}

function team(page: Page, n: number) {
  return page.getByRole("group", { name: `Équipe ${n}`, exact: true });
}

/** The game this page just created, read from the URL. */
async function seatsOf(gameId: string) {
  const { data, error } = await adminClient()
    .from("games")
    .select("mode, game_players(player_id, seat_order, team)")
    .eq("id", gameId)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  const seats = [...(data.game_players ?? [])].sort(
    (a, b) => a.seat_order - b.seat_order,
  );

  return { mode: data.mode as string, seats };
}

test("offers the team mode only when the player count has a format", async ({
  page,
}) => {
  const game = await seedTeamGame();
  const players = await seedPlayers(4);

  try {
    await funnelToRecap(page, players.slice(0, 3), undefined, game.name);
    await expect(
      page.getByText("4 · Vérifie et lance la partie"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Par équipes" })).toHaveCount(
      0,
    );

    await funnelToRecap(page, players, undefined, game.name);
    await expect(
      page.getByRole("button", { name: "Classique", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "Par équipes", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("heading", { name: "Équipes" })).toHaveCount(0);
  } finally {
    await dropSeeded(adminClient(), {
      boardgames: [game.id],
      playerNames: players,
    });
  }
});

test("splits players into alternating teams", async ({ page }) => {
  const game = await seedTeamGame();
  const players = await seedPlayers(4);
  const [a, b, c, d] = players;
  let gameId: string | null = null;

  try {
    await funnelToRecap(page, players, undefined, game.name);
    await page
      .getByRole("button", { name: "Par équipes", exact: true })
      .click();
    await expect(page.getByRole("heading", { name: "Équipes" })).toBeVisible();

    // Dealt round the table: a and c against b and d — already alternating.
    await expect(team(page, 1).getByRole("button")).toHaveText([a, c]);
    await expect(team(page, 2).getByRole("button")).toHaveText([b, d]);
    await expect(seatOrder(page)).toHaveText(seatsText([a, b, c, d]));

    // b joins team 1: three against one, the launch is held.
    await team(page, 2).getByRole("button", { name: b, exact: true }).click();
    await expect(team(page, 1).getByRole("button")).toHaveCount(3);
    await expect(
      page.getByText("Les équipes doivent être de même taille."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Créer la partie" }),
    ).toBeDisabled();

    // c goes over: a + b against c + d, seated turn about.
    await team(page, 1).getByRole("button", { name: c, exact: true }).click();
    await expect(
      page.getByText("Les équipes doivent être de même taille."),
    ).toBeHidden();
    await expect(seatOrder(page)).toHaveText(seatsText([a, c, b, d]));

    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmCreate(page);

    const idOf = await playerIds(players);
    const created = await seatsOf(gameId);

    expect(created.mode).toBe("teams");
    expect(created.seats.map(s => [s.player_id, s.team])).toEqual([
      [idOf(a), 1],
      [idOf(c), 2],
      [idOf(b), 1],
      [idOf(d), 2],
    ]);
  } finally {
    await dropSeeded(adminClient(), {
      games: [gameId],
      boardgames: [game.id],
      playerNames: players,
    });
  }
});

test("wheel keeps teammates apart", async ({ page }) => {
  const game = await seedTeamGame();
  const players = await seedPlayers(4);
  const [a, b, c, d] = players;

  try {
    // Reduced motion → the wheel jumps straight to its result.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await funnelToRecap(page, players, undefined, game.name);
    await page
      .getByRole("button", { name: "Par équipes", exact: true })
      .click();

    // a + b against c + d → seated a, c, b, d.
    await team(page, 2).getByRole("button", { name: b, exact: true }).click();
    await team(page, 1).getByRole("button", { name: c, exact: true }).click();
    await expect(seatOrder(page)).toHaveText(seatsText([a, c, b, d]));

    await page.getByRole("button", { name: "🎡 Tirer au sort" }).click();
    const wheel = page.getByRole("dialog", { name: "Roue du premier joueur" });
    await wheel.getByRole("button", { name: "Tourner la roue" }).click();
    const confirm = wheel.getByRole("button", { name: /commence$/ });
    const winner = ((await confirm.textContent()) ?? "")
      .replace(/\s*commence$/, "")
      .trim();
    await confirm.click();
    await expect(wheel).toBeHidden();

    // The table turned round to the winner, nobody changing neighbours.
    const round = [a, c, b, d];
    const lead = round.indexOf(winner);
    const turned = [...round.slice(lead), ...round.slice(0, lead)];
    await expect(seatOrder(page)).toHaveText(seatsText(turned));

    const teamOf = new Map([
      [a, 1],
      [b, 1],
      [c, 2],
      [d, 2],
    ]);
    turned.forEach((name, i) => {
      expect(teamOf.get(name)).not.toBe(
        teamOf.get(turned[(i + 1) % turned.length]),
      );
    });
  } finally {
    await dropSeeded(adminClient(), {
      boardgames: [game.id],
      playerNames: players,
    });
  }
});

test("switching back to classic drops the teams", async ({ page }) => {
  const game = await seedTeamGame();
  const players = await seedPlayers(4);
  let gameId: string | null = null;

  try {
    await funnelToRecap(page, players, undefined, game.name);
    await page
      .getByRole("button", { name: "Par équipes", exact: true })
      .click();
    await expect(page.getByRole("heading", { name: "Équipes" })).toBeVisible();

    await page.getByRole("button", { name: "Classique", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Équipes" })).toHaveCount(0);

    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmCreate(page);

    const created = await seatsOf(gameId);

    expect(created.mode).toBe("classic");
    expect(created.seats.map(s => s.team)).toEqual([null, null, null, null]);
  } finally {
    await dropSeeded(adminClient(), {
      games: [gameId],
      boardgames: [game.id],
      playerNames: players,
    });
  }
});

test("a chained party keeps the mode and the teams", async ({ page }) => {
  const admin = adminClient();
  const name = `E2E Équipes enchaînées ${Date.now().toString(36)}`;
  const bgId = await seedBoardgame(admin, {
    name,
    minPlayers: 3,
    maxPlayers: 5,
    isChainable: true,
    scoring: {
      timing: "final",
      entry: "total",
      winCondition: { type: "highest" },
    },
    teamFormats: TEAM_FORMATS,
  });
  const players = await seedPlayers(4);
  const [a, b, c, d] = players;
  const idOf = await playerIds(players);
  const games: Array<string | null> = [];

  try {
    // A party just played in teams: a + c against b + d, seated turn about.
    const first = await seedParty(
      admin,
      bgId,
      players.map((player, seat) => ({
        playerId: idOf(player),
        score: 10 * (seat + 1),
        isWinner: seat % 2 === 1,
        team: (seat % 2) + 1,
      })),
      { mode: "teams" },
    );
    games.push(first);

    await page.goto(`/games/${first}/play`);
    await page
      .getByRole("button", { name: "Enchaîner une nouvelle partie" })
      .click();

    const recap = page.getByRole("dialog");
    await expect(
      recap.getByText(`Équipe 1 : ${a} + ${c} · Équipe 2 : ${b} + ${d}`),
    ).toBeVisible();

    await recap.getByRole("button", { name: "Enchaîner", exact: true }).click();
    await expect(page).not.toHaveURL(new RegExp(`/games/${first}/play$`));
    await expect(page).toHaveURL(/\/games\/[0-9a-f-]+\/play$/);

    const next = page.url().match(/games\/([0-9a-f-]+)\/play/)?.[1] ?? "";
    games.push(next);

    const dealt = await seatsOf(next);

    expect(dealt.mode).toBe("teams");
    expect(dealt.seats.map(s => [s.player_id, s.team])).toEqual([
      [idOf(a), 1],
      [idOf(b), 2],
      [idOf(c), 1],
      [idOf(d), 2],
    ]);
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});
