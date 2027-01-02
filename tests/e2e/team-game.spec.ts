import { openScoreSheet } from "./utils/end-of-game";
import { confirmCreate, confirmLaunch, funnelToRecap } from "./utils/funnel";
import {
  adminClient,
  CODE_NAMES_NAME,
  dropSeeded,
  playerIds,
  seedBoardgame,
  seedParty,
  seedPlayers,
  seedTurns,
} from "./utils/supabase";
import { expect, type Locator, type Page, test } from "./utils/test";

/**
 * Parties played in teams. The core journeys — launching in teams with the
 * seats alternated, ending one with its whole team crowned, and keeping it out
 * of the individual stats — are tagged `@critical`; the rest runs in the full
 * suite only. The game is a throwaway one played two against two at four, the
 * teams seated turn about — Symbiose's format — so no real game's sheet can
 * move under the test.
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
    await expect(
      page.getByRole("button", { name: "Par équipes", exact: true }),
    ).toHaveCount(0);

    // The funnel is kept as it was left: back to the players for the fourth.
    await page.getByRole("button", { name: "← Retour" }).click();
    await page.getByRole("button", { name: players[3], exact: true }).click();
    await page.getByRole("button", { name: "Continuer →" }).click();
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

test("splits players into alternating teams", { tag: "@critical" }, async ({
  page,
}) => {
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
      page.getByRole("button", { name: "Créer la partie", exact: true }),
    ).toBeDisabled();

    // c goes over: a + b against c + d, seated turn about.
    await team(page, 1).getByRole("button", { name: c, exact: true }).click();
    await expect(
      page.getByText("Les équipes doivent être de même taille."),
    ).toBeHidden();
    await expect(seatOrder(page)).toHaveText(seatsText([a, c, b, d]));

    await page
      .getByRole("button", { name: "Créer la partie", exact: true })
      .click();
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

    await page
      .getByRole("button", { name: "🎡 Tirer au sort", exact: true })
      .click();
    const wheel = page.getByRole("dialog", { name: "Roue du premier joueur" });
    await wheel
      .getByRole("button", { name: "Tourner la roue", exact: true })
      .click();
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

    await page
      .getByRole("button", { name: "Créer la partie", exact: true })
      .click();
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

/** The seat order panel's list, top seat first. */
function panelSeats(page: Page) {
  return page
    .getByRole("list", { name: "Ordre des joueurs" })
    .getByRole("listitem");
}

test("the seat order panel only saves an order that keeps teams alternating", async ({
  page,
}) => {
  const game = await seedTeamGame();
  const players = await seedPlayers(4);
  const [a, b, c, d] = players;
  let gameId: string | null = null;

  try {
    await funnelToRecap(page, players, undefined, game.name);
    await page
      .getByRole("button", { name: "Par équipes", exact: true })
      .click();
    // Dealt a + c against b + d, seated a, b, c, d.
    await page
      .getByRole("button", { name: "Créer la partie", exact: true })
      .click();
    gameId = await confirmLaunch(page);
    const idOf = await playerIds(players);

    await page.getByText("Corriger l'ordre des joueurs").click();
    const save = page.getByRole("button", { name: "Enregistrer l'ordre" });

    // b up: b, a, c, d — a and c sit side by side, the order is refused.
    await panelSeats(page)
      .nth(1)
      .getByRole("button", { name: "Monter" })
      .click();
    await save.click();
    await expect(
      page.getByText(
        "Les coéquipiers doivent rester en alternance autour de la table.",
      ),
    ).toBeVisible();
    expect((await seatsOf(gameId)).seats.map(s => s.player_id)).toEqual(
      [a, b, c, d].map(idOf),
    );

    // Back, then a down to the end: b, c, d, a — the table turned, saved.
    await page
      .locator("details")
      .filter({ hasText: "Corriger l'ordre des joueurs" })
      .getByRole("button", { name: "Annuler", exact: true })
      .click();
    for (const index of [0, 1, 2]) {
      await panelSeats(page)
        .nth(index)
        .getByRole("button", { name: "Descendre" })
        .click();
    }
    await expect(panelSeats(page)).toHaveText([
      new RegExp(b),
      new RegExp(c),
      new RegExp(d),
      new RegExp(a),
    ]);
    await save.click();
    await expect(save).toBeDisabled();
    await expect(
      page.getByText(
        "Les coéquipiers doivent rester en alternance autour de la table.",
      ),
    ).toBeHidden();
    await expect
      .poll(async () =>
        (await seatsOf(gameId as string)).seats.map(s => s.player_id),
      )
      .toEqual([b, c, d, a].map(idOf));
  } finally {
    await dropSeeded(adminClient(), {
      games: [gameId],
      boardgames: [game.id],
      playerNames: players,
    });
  }
});

type ChainedTeamParty = {
  players: string[];
  idOf: (name: string) => string;
  recap: Locator;
  /** Deals the next party from the recap and reads its mode and seats back. */
  chain: () => Promise<Awaited<ReturnType<typeof seatsOf>>>;
};

/**
 * A party just played in teams — players a + c against b + d, seated turn
 * about, on a chainable game with {@link TEAM_FORMATS} — and its chain recap
 * open. `beforeOpen` runs once the party is seeded, before the page loads.
 * Everything seeded, the dealt party included, is dropped afterwards.
 */
async function withChainedTeamParty(
  page: Page,
  label: string,
  body: (party: ChainedTeamParty) => Promise<void>,
  beforeOpen?: (party: { bgId: string }) => Promise<void>,
): Promise<void> {
  const admin = adminClient();
  const bgId = await seedBoardgame(admin, {
    name: `E2E ${label} ${Date.now().toString(36)}`,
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
  const idOf = await playerIds(players);
  const games: Array<string | null> = [];

  try {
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
    await beforeOpen?.({ bgId });

    await page.goto(`/games/${first}/play`);
    await page
      .getByRole("button", {
        name: "Enchaîner une nouvelle partie",
        exact: true,
      })
      .click();

    const recap = page.getByRole("dialog").first();

    await body({
      players,
      idOf,
      recap,
      chain: async () => {
        await recap
          .getByRole("button", { name: "Enchaîner", exact: true })
          .click();
        await expect(page).not.toHaveURL(new RegExp(`/games/${first}/play$`));
        await expect(page).toHaveURL(/\/games\/[0-9a-f-]+\/play$/);

        const next = page.url().match(/games\/([0-9a-f-]+)\/play/)?.[1] ?? "";
        games.push(next);

        return seatsOf(next);
      },
    });
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
}

test("a chained party keeps the mode and the teams", async ({ page }) => {
  await withChainedTeamParty(
    page,
    "Équipes enchaînées",
    async ({ players, idOf, recap, chain }) => {
      const [a, b, c, d] = players;

      await expect(
        recap.getByText(`Équipe 1 : ${a} + ${c} · Équipe 2 : ${b} + ${d}`),
      ).toBeVisible();

      const dealt = await chain();

      expect(dealt.mode).toBe("teams");
      expect(dealt.seats.map(s => [s.player_id, s.team])).toEqual([
        [idOf(a), 1],
        [idOf(b), 2],
        [idOf(c), 1],
        [idOf(d), 2],
      ]);
    },
  );
});

test("a chained party says so when the teams no longer fit the table", async ({
  page,
}) => {
  await withChainedTeamParty(
    page,
    "Équipes défaites",
    async ({ players, idOf, recap, chain }) => {
      const [a, b, c, d] = players;
      const picker = page.getByRole("dialog", {
        name: "Joueurs de la prochaine partie",
      });
      const mode = "Classique : la tablée a changé, les équipes ne suivent pas";

      // Same table: the teams carry over, nothing to warn about.
      await expect(
        recap.getByText(`Équipe 1 : ${a} + ${c} · Équipe 2 : ${b} + ${d}`),
      ).toBeVisible();
      await expect(recap.getByText(mode)).toBeHidden();

      // d goes home: three players, no format, the next party is classic.
      await page
        .getByRole("button", { name: "👥 Modifier les joueurs", exact: true })
        .click();
      await picker.getByRole("button", { name: new RegExp(`^${d}`) }).click();
      await picker
        .getByRole("button", { name: "Valider", exact: true })
        .click();
      await expect(picker).toBeHidden();

      await expect(recap.getByText(mode)).toBeVisible();
      await expect(recap.getByText(/Équipe 1 :/)).toBeHidden();

      const dealt = await chain();

      expect(dealt.mode).toBe("classic");
      expect(dealt.seats.map(s => [s.player_id, s.team])).toEqual([
        [idOf(a), null],
        [idOf(b), null],
        [idOf(c), null],
      ]);
    },
  );
});

test("a chained party with the same table but no team format left says why", async ({
  page,
}) => {
  await withChainedTeamParty(
    page,
    "Équipes sans format",
    async ({ recap }) => {
      await expect(
        recap.getByText("Classique : les équipes ne suivent pas", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(recap.getByText(/la tablée a changé/)).toBeHidden();
    },
    // The game sheet lost its team formats since: the same four can't be
    // dealt in teams, and nobody moved.
    async ({ bgId }) => {
      const { error } = await adminClient()
        .from("boardgames")
        .update({ team_formats: null })
        .eq("id", bgId);
      expect(error).toBeNull();
    },
  );
});

const TEAM_NOTE =
  "En équipe, ces cartes se comptent sur le plateau du coéquipier uniquement";

/**
 * A mare like Symbiose's, one card per zone so a player's sheet is three
 * boxes: the side columns carry the reminder, the centre does not.
 */
const GRID_SCORING = {
  timing: "final",
  entry: "categories",
  winCondition: { type: "highest" },
  sheet: [
    { key: "left", label: "Colonne gauche", teamNote: TEAM_NOTE },
    { key: "centre", label: "Colonnes centrales" },
    { key: "right", label: "Colonne droite", teamNote: TEAM_NOTE },
  ],
  grid: {
    rows: 1,
    zones: [
      { category: "left", columns: 1 },
      { category: "centre", columns: 1 },
      { category: "right", columns: 1 },
    ],
  },
};

/** The team notes on the sheet, one per distinct reminder. */
function teamNotes(page: Page) {
  return page.getByRole("note").filter({ hasText: TEAM_NOTE });
}

test("ends a team game", { tag: "@critical" }, async ({ page }) => {
  const admin = adminClient();
  const bgId = await seedBoardgame(admin, {
    name: `E2E Mare en équipes ${Date.now().toString(36)}`,
    minPlayers: 2,
    maxPlayers: 5,
    scoring: GRID_SCORING,
    teamFormats: TEAM_FORMATS,
  });
  const drawn = await seedPlayers(4);
  // The 21/12 night, seated turn about: Lulu + Yannou against Lucie + Rémi.
  // Lulu sits first but comes after Yannou alphabetically, so the team is
  // named in another order than it sat: « Yannou + Lulu » on every screen.
  const players = [drawn[2], drawn[1], drawn[0], drawn[3]];
  const [lulu, lucie, yannou, remi] = players;
  const idOf = await playerIds(players);
  const games: string[] = [];

  try {
    // The same game in classic first: no reminder anywhere on the sheet.
    const classic = await seedParty(
      admin,
      bgId,
      players.map(p => ({ playerId: idOf(p), score: null })),
      { ongoing: true },
    );
    games.push(classic);
    await page.goto(`/games/${classic}/play`);
    await openScoreSheet(page, "Compter les points");
    await expect(page.getByTestId("score-grid")).toBeVisible();
    await expect(page.getByText(TEAM_NOTE)).toHaveCount(0);

    const party = await seedParty(
      admin,
      bgId,
      players.map((p, seat) => ({
        playerId: idOf(p),
        score: null,
        team: (seat % 2) + 1,
      })),
      { ongoing: true, mode: "teams" },
    );
    games.push(party);
    await page.goto(`/games/${party}/play`);
    await openScoreSheet(page, "Compter les points");

    // The reminder names both side columns, and only them.
    await expect(teamNotes(page)).toHaveCount(1);
    await expect(teamNotes(page)).toContainText("Colonne gauche");
    await expect(teamNotes(page)).toContainText("Colonne droite");
    await expect(teamNotes(page)).not.toContainText("Colonnes centrales");

    const sheets: Array<[string, number, number, number]> = [
      [yannou, 20, 65, 20], // 105
      [lucie, 10, 58, 10], // 78
      [lulu, 10, 42, 10], // 62
      [remi, 5, 43, 5], // 53
    ];
    for (const [name, left, centre, right] of sheets) {
      for (const [zone, value] of [
        ["Colonne gauche", left],
        ["Colonnes centrales", centre],
        ["Colonne droite", right],
      ] as const) {
        await page
          .getByRole("spinbutton", { name: `${zone} 1 — ${name}` })
          .fill(String(value));
      }
    }
    await page
      .getByRole("button", { name: "Total final", exact: true })
      .click();

    // Two teams, two places: the losers first, the winners last — and the
    // reveal never stops on a tie-break.
    await expect(page.getByText("Classement final")).toBeVisible();
    const places = page.getByRole("listitem").filter({ hasText: " — " });
    await page.getByRole("button", { name: "Afficher", exact: true }).click();
    await expect(places).toHaveCount(1);
    await expect(places.first()).toContainText(`${lucie} + ${remi} — 131`);
    await page.getByRole("button", { name: "Suivant", exact: true }).click();
    await expect(places).toHaveCount(2);
    await expect(places.nth(0)).toContainText(`${yannou} + ${lulu} — 167`);
    await expect(places.nth(0)).toContainText("🏆");
    await expect(places.nth(0)).toContainText(`${yannou} 105`);
    await expect(places.nth(1)).toContainText(`${lucie} + ${remi} — 131`);
    await expect(places.nth(1)).not.toContainText("🏆");

    // Recorded at once: the whole winning team, nobody else.
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_players")
          .select("player_id, is_winner, score")
          .eq("game_id", party);

        return (data ?? [])
          .filter(r => r.is_winner)
          .map(r => r.player_id)
          .sort();
      })
      .toEqual([idOf(lulu), idOf(yannou)].sort());

    await page
      .getByRole("button", { name: "Voir les scores", exact: true })
      .click();
    await expect(page.getByText("Feuille de scores")).toBeVisible();

    // The columns go by team, under « Équipe 1 » and « Équipe 2 », and the
    // team's total spans its members.
    const table = page.getByRole("table");
    await expect(table.getByRole("columnheader")).toContainText([
      "Équipe 1",
      "Équipe 2",
    ]);
    const total = table.getByRole("row", { name: /Total équipe/ });
    await expect(total.getByRole("cell")).toHaveText([/167/, /131/]);
    const rank = table.getByRole("row", { name: /^Rang/ });
    await expect(rank.getByRole("cell")).toHaveText([/🏆/, /🏆/, /^2$/, /^2$/]);
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

/** A four-seat party in teams, seated turn about: seats 0 and 2 against 1 and 3. */
function inTeams(
  idOf: (name: string) => string,
  players: readonly string[],
  scores: ReadonlyArray<number | null> = [null, null, null, null],
) {
  return players.map((p, seat) => ({
    playerId: idOf(p),
    score: scores[seat] ?? null,
    team: (seat % 2) + 1,
  }));
}

async function winnersOf(gameId: string): Promise<string[]> {
  const { data } = await adminClient()
    .from("game_players")
    .select("player_id, is_winner")
    .eq("game_id", gameId);

  return (data ?? [])
    .filter(r => r.is_winner)
    .map(r => r.player_id)
    .sort();
}

test("a team game won by hand crowns whole teams", async ({ page }) => {
  const admin = adminClient();
  // Nothing scored: the table names the winner.
  const bgId = await seedBoardgame(admin, {
    name: `E2E Équipes sans score ${Date.now().toString(36)}`,
    minPlayers: 2,
    maxPlayers: 5,
    teamFormats: TEAM_FORMATS,
  });
  const players = await seedPlayers(4);
  const [a, b, c, d] = players;
  const idOf = await playerIds(players);
  const games: string[] = [];

  try {
    const party = await seedParty(admin, bgId, inTeams(idOf, players), {
      ongoing: true,
      mode: "teams",
    });
    games.push(party);
    await page.goto(`/games/${party}/play`);

    const end = page.getByRole("button", {
      name: "Terminer la partie",
      exact: true,
    });
    const confirm = page.getByRole("button", { name: "Terminer", exact: true });
    const name = page.getByRole("button", {
      name: "Désigner le gagnant",
      exact: true,
    });
    const ask = page.getByText("Quelle équipe a gagné ?");

    await end.click();
    await expect(confirm.or(ask)).toBeVisible();
    if (!(await ask.isVisible())) {
      await confirm.click();
      await name.click();
    }

    // Teams are offered, not players.
    // Named « Équipe N » and its members, a 🏆 joining once picked.
    const team1 = page.getByRole("button", {
      name: new RegExp(`^Équipe 1 (🏆 )?${a} \\+ ${c}$`),
    });
    const team2 = page.getByRole("button", {
      name: new RegExp(`^Équipe 2 (🏆 )?${b} \\+ ${d}$`),
    });
    await expect(team1).toBeVisible();
    await expect(
      page.getByRole("button", { name: a, exact: true }),
    ).toHaveCount(0);

    await team2.click();
    await expect(team2).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Terminer", exact: true }).click();

    await expect
      .poll(() => winnersOf(party))
      .toEqual([idOf(b), idOf(d)].sort());
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

test("Code Names at five: always in teams, two against three, one team named the winner", async ({
  page,
}) => {
  const players = await seedPlayers(5);
  const [a, b, c, d, e] = players;
  const idOf = await playerIds(players);
  let gameId: string | null = null;

  try {
    await funnelToRecap(page, players, undefined, CODE_NAMES_NAME);

    // Dealt round the table at once: no mode is offered.
    await expect(team(page, 1).getByRole("button")).toHaveText([a, c, e]);
    await expect(team(page, 2).getByRole("button")).toHaveText([b, d]);
    for (const mode of ["Classique", "Par équipes"]) {
      await expect(
        page.getByRole("button", { name: mode, exact: true }),
      ).toHaveCount(0);
    }

    const create = page.getByRole("button", {
      name: "Créer la partie",
      exact: true,
    });
    const rule = page.getByText("Au moins 2 joueurs par équipe.");

    // b leaves d alone: four against one, the launch is held.
    await team(page, 2).getByRole("button", { name: b, exact: true }).click();
    await expect(rule).toBeVisible();
    await expect(create).toBeDisabled();

    // a and c go over: b + e against a + c + d.
    await team(page, 1).getByRole("button", { name: a, exact: true }).click();
    await team(page, 1).getByRole("button", { name: c, exact: true }).click();
    await expect(rule).toBeHidden();

    await create.click();
    gameId = await confirmLaunch(page);

    const created = await seatsOf(gameId);

    // Everybody in the seat he was picked in, whatever his team.
    expect(created.mode).toBe("teams");
    expect(created.seats.map(s => [s.player_id, s.team])).toEqual([
      [idOf(a), 2],
      [idOf(b), 1],
      [idOf(c), 2],
      [idOf(d), 2],
      [idOf(e), 1],
    ]);

    // The screen says who plays with whom while there is nothing to count.
    await expect(
      page.getByRole("listitem").filter({ hasText: "Équipe 1" }),
    ).toHaveText(`Équipe 1${b} + ${e}`);
    await expect(
      page.getByRole("listitem").filter({ hasText: "Équipe 2" }),
    ).toHaveText(`Équipe 2${a} + ${c} + ${d}`);

    // Nothing is counted: the table names the team that won.
    await page
      .getByRole("button", { name: "Terminer la partie", exact: true })
      .click();
    await expect(page.getByText("Quelle équipe a gagné ?")).toBeVisible();
    await page
      .getByRole("button", { name: `Équipe 2 ${a} + ${c} + ${d}` })
      .click();
    await page.getByRole("button", { name: "Terminer", exact: true }).click();

    await expect(page.getByText("Partie terminée !")).toBeVisible();
    await expect(page.getByText(`${a} + ${c} + ${d}`)).toBeVisible();
    // No party in teams counts towards the evening's facts: none is promised.
    await expect(page.getByText(/Les faits de la soirée/)).toHaveCount(0);
    await expect
      .poll(() => winnersOf(gameId as string))
      .toEqual([idOf(a), idOf(c), idOf(d)].sort());
  } finally {
    await dropSeeded(adminClient(), { games: [gameId], playerNames: players });
  }
});

test("a team race is won by the best team on the live totals", async ({
  page,
}) => {
  const admin = adminClient();
  const bgId = await seedBoardgame(admin, {
    name: `E2E Course en équipes ${Date.now().toString(36)}`,
    minPlayers: 2,
    maxPlayers: 5,
    roundLimit: null,
    scoring: {
      timing: "live",
      entry: "total",
      stopCondition: { type: "scoreTarget", field: "pointsToWin" },
      winCondition: { type: "highest" },
    },
    teamFormats: TEAM_FORMATS,
  });
  await admin.from("config_templates").insert({
    boardgame_id: bgId,
    fields: [
      {
        key: "pointsToWin",
        label: "Points pour gagner",
        type: "integer",
        default: 10,
      },
    ],
  });
  const players = await seedPlayers(4);
  const [a, b, c, d] = players;
  const idOf = await playerIds(players);
  const games: string[] = [];

  try {
    // a will reach the target, but b + d are ahead as a team: 15 against 10.
    const party = await seedParty(
      admin,
      bgId,
      inTeams(idOf, players, [0, 8, 0, 7]),
      { ongoing: true, mode: "teams", configValues: { pointsToWin: 10 } },
    );
    games.push(party);
    await page.goto(`/games/${party}/play`);

    await page
      .getByRole("button", { name: "Ouvrir les scores", exact: true })
      .click();
    const field = page.getByLabel(`Score de ${a}`);
    await field.fill("10");
    await field.press("Enter");

    const dialog = page.getByRole("dialog", { name: "Fin de partie" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("listitem")).toHaveText([
      new RegExp(`Équipe 1${a} \\+ ${c}10 pts`),
      new RegExp(`Équipe 2🏆 ${b} \\+ ${d}15 pts`),
    ]);
    await dialog.getByRole("button", { name: "Terminer", exact: true }).click();

    await expect
      .poll(() => winnersOf(party))
      .toEqual([idOf(b), idOf(d)].sort());
  } finally {
    await admin.from("config_templates").delete().eq("boardgame_id", bgId);
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

test("a team note shows under a line and under a section", async ({ page }) => {
  const admin = adminClient();
  const bgId = await seedBoardgame(admin, {
    name: `E2E Feuille en équipes ${Date.now().toString(36)}`,
    minPlayers: 2,
    maxPlayers: 5,
    scoring: {
      timing: "final",
      entry: "categories",
      winCondition: { type: "highest" },
      sheet: [
        {
          label: "Animaux",
          teamNote: "Rappel de section",
          categories: [
            { key: "bears", label: "Ours" },
            { key: "foxes", label: "Renards", teamNote: "Rappel de ligne" },
          ],
        },
        { key: "cones", label: "Pommes de pin" },
      ],
    },
    teamFormats: TEAM_FORMATS,
  });
  const players = await seedPlayers(4);
  const idOf = await playerIds(players);
  const games: string[] = [];

  try {
    const classic = await seedParty(
      admin,
      bgId,
      players.map(p => ({ playerId: idOf(p), score: null })),
      { ongoing: true },
    );
    games.push(classic);
    await page.goto(`/games/${classic}/play`);
    await openScoreSheet(page, "Compter les points");
    await expect(page.getByText("Total final")).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);

    const party = await seedParty(admin, bgId, inTeams(idOf, players), {
      ongoing: true,
      mode: "teams",
    });
    games.push(party);
    await page.goto(`/games/${party}/play`);
    await openScoreSheet(page, "Compter les points");

    await expect(page.getByRole("note")).toHaveText([
      "Rappel de section",
      "Rappel de ligne",
    ]);
    // The line's reminder sits right after its cells, before the next line.
    const line = page.getByRole("note").filter({ hasText: "Rappel de ligne" });
    const foxes = page.getByLabel(`Renards — ${players[3]}`);
    const cones = page.getByLabel(`Pommes de pin — ${players[0]}`);
    const [noteBox, foxBox, coneBox] = await Promise.all([
      line.boundingBox(),
      foxes.boundingBox(),
      cones.boundingBox(),
    ]);
    expect(noteBox?.y ?? 0).toBeGreaterThan(foxBox?.y ?? Infinity);
    expect(noteBox?.y ?? Infinity).toBeLessThan(coneBox?.y ?? 0);
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

test("a team game's finished panel wears no individual record", async ({
  page,
}) => {
  const admin = adminClient();
  const bgId = await seedBoardgame(admin, {
    name: `E2E Records en équipes ${Date.now().toString(36)}`,
    minPlayers: 2,
    maxPlayers: 5,
    scoring: {
      timing: "final",
      entry: "total",
      winCondition: { type: "highest" },
      // The smallest win: the team party's second winner (20) would take it.
      extraRecords: ["lowestWin"],
    },
    teamFormats: TEAM_FORMATS,
  });
  const players = await seedPlayers(4);
  const idOf = await playerIds(players);
  const games: string[] = [];
  // Any record badge: a personal best (PB) or the game's record (WR).
  const badges = page.getByText(/^(⭐ )?(WR|PB)\d*$/);

  /**
   * Opens a finished party's score panel once the history its records are
   * read against has arrived and been drawn — so a badge that is absent is
   * absent, not still on its way.
   */
  async function openPanel(gameId: string) {
    const history = page.waitForResponse(
      r => r.url().includes("/rest/v1/games") && r.url().includes("game_turns"),
    );
    await page.goto(`/games/${gameId}/play`);
    await history;
    await page.evaluate(
      () =>
        new Promise(done =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    await page
      .getByRole("button", { name: "Voir le score final", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Score final" }),
    ).toBeVisible();
  }

  const classicTable = (scores: number[]) =>
    players.map((p, seat) => ({
      playerId: idOf(p),
      score: scores[seat],
      isWinner: seat === 0,
    }));

  try {
    // The control: a classic party beating an earlier one wears its marks.
    games.push(await seedParty(admin, bgId, classicTable([50, 30, 20, 10])));
    const classic = await seedParty(
      admin,
      bgId,
      classicTable([90, 30, 20, 10]),
    );
    games.push(classic);
    await openPanel(classic);
    await expect(badges.first()).toBeVisible();

    // A team party scoring higher still: no record worn on its panel.
    const party = await seedParty(
      admin,
      bgId,
      inTeams(idOf, players, [120, 30, 20, 10]).map((s, seat) => ({
        ...s,
        isWinner: seat % 2 === 0,
      })),
      { mode: "teams" },
    );
    games.push(party);
    // Even a shared tie-break left on the row by some other writer is no
    // ex æquo between teammates.
    await admin
      .from("games")
      .update({
        tie_break: {
          tied: [idOf(players[0]), idOf(players[2])],
          steps: [],
          shared: true,
        },
      })
      .eq("id", party)
      .throwOnError();
    await openPanel(party);
    await expect(page.getByText("120", { exact: true }).first()).toBeVisible();
    await expect(badges).toHaveCount(0);
    await expect(page.getByText(/Victoire partagée/)).toHaveCount(0);
    await expect(page.getByText(/ont terminé à égalité/)).toHaveCount(0);
    // Nor announced on the finished screen behind it.
    await expect(page.getByText("Record du jeu battu")).toHaveCount(0);
    await expect(
      page.getByText("Record de la plus petite victoire"),
    ).toHaveCount(0);
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

test("a team game stays out of the stats and shows in the history", {
  tag: "@critical",
}, async ({ page }) => {
  const admin = adminClient();
  const bgId = await seedBoardgame(admin, {
    name: `E2E Stats en équipes ${Date.now().toString(36)}`,
    minPlayers: 2,
    maxPlayers: 5,
    scoring: {
      timing: "final",
      entry: "total",
      winCondition: { type: "highest" },
    },
    teamFormats: TEAM_FORMATS,
  });
  const players = await seedPlayers(4);
  const idOf = await playerIds(players);
  const games: string[] = [];

  /**
   * A player's line of the ranking. Its button is named after the whole line
   * (rank, name, figures), so the name is matched on its own text, exactly.
   */
  const rankingRow = (name: string) =>
    page.getByRole("listitem").filter({
      has: page
        .getByRole("button")
        .filter({ has: page.getByText(name, { exact: true }) }),
    });

  /** A player's line of the ranking: win rate, parties, time index. */
  async function statsOf(name: string): Promise<string[]> {
    const row = rankingRow(name);
    await expect(row).toHaveCount(1);

    return Promise.all(
      ["ranking-win-rate", "ranking-games", "ranking-time"].map(id =>
        row
          .getByTestId(id)
          .textContent()
          .then(text => text ?? ""),
      ),
    );
  }

  try {
    // A classic duel the first player wins over the second.
    games.push(
      await seedParty(admin, bgId, [
        { playerId: idOf(players[0]), score: 30, isWinner: true },
        { playerId: idOf(players[1]), score: 20, isWinner: false },
      ]),
    );
    await page.goto("/stats");
    await expect(page.getByText("Classement des joueurs")).toBeVisible();
    const before = [await statsOf(players[0]), await statsOf(players[1])];
    expect(before[1].slice(0, 2)).toEqual(["0%", "1"]);

    // Then a party in teams the second player's team wins, with long turns —
    // the third player seated before the first, his teammate.
    const seated = [players[2], players[1], players[0], players[3]];
    const party = await seedParty(
      admin,
      bgId,
      inTeams(idOf, seated, [10, 60, 10, 50]).map((s, seat) => ({
        ...s,
        isWinner: seat % 2 === 1,
      })),
      { mode: "teams" },
    );
    games.push(party);
    await seedTurns(
      admin,
      party,
      seated.map((p, seat) => ({
        playerId: idOf(p),
        round: 1,
        turnNo: seat + 1,
        durationS: 900,
      })),
    );

    // The winning member's parties and wins are what they were, the loser's
    // too, and the two who only played in teams have no line at all.
    await page.reload();
    await expect(page.getByText("Classement des joueurs")).toBeVisible();
    expect([await statsOf(players[0]), await statsOf(players[1])]).toEqual(
      before,
    );
    for (const name of players.slice(2)) {
      await expect(rankingRow(name)).toHaveCount(0);
    }

    // The history shows it, badged, with its teams named by their members —
    // alphabetically, not in the order they sat.
    await page.goto("/games?vue=terminees");
    const card = page
      .getByRole("listitem")
      .filter({ hasText: `${players[0]} + ${players[2]}` });
    await expect(card).toHaveCount(1);
    await expect(card.getByText("Équipes", { exact: true })).toBeVisible();
    await expect(card).toContainText(
      `${players[0]} + ${players[2]} · ${players[1]} + ${players[3]}`,
    );
    await expect(card).toContainText(
      `🏆 ${players[1]} + ${players[3]} (110 pts)`,
    );
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

test("a team game shows in the team section and the team records", async ({
  page,
}) => {
  const admin = adminClient();
  const name = `E2E Section équipes ${Date.now().toString(36)}`;
  const bgId = await seedBoardgame(admin, {
    name,
    minPlayers: 2,
    maxPlayers: 5,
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
  const games: string[] = [];
  const rubric = page.getByRole("region", { name: "En équipe" });
  /** A team as the app names it: its members in French alphabetical order. */
  const label = (...names: string[]) =>
    [...names].sort((x, y) => x.localeCompare(y, "fr")).join(" + ");

  try {
    // No party in teams yet: the game's records carry no team rubric.
    await page.goto(`/boardgames/${bgId}/records`);
    await expect(page.getByText("Non attribué").first()).toBeVisible();
    await expect(rubric).toHaveCount(0);

    // a + c 167 against b + d 131, then a + b 150 against c + d 150 — a tie,
    // which both teams win.
    games.push(
      await seedParty(
        admin,
        bgId,
        inTeams(idOf, players, [105, 78, 62, 53]).map((s, seat) => ({
          ...s,
          isWinner: seat % 2 === 0,
        })),
        { mode: "teams", endedAt: "2026-12-21T20:00:00Z" },
      ),
    );
    games.push(
      await seedParty(
        admin,
        bgId,
        [a, c, b, d].map((p, seat) => ({
          playerId: idOf(p),
          score: [80, 90, 70, 60][seat],
          team: (seat % 2) + 1,
          isWinner: true,
        })),
        { mode: "teams", endedAt: "2026-12-22T20:00:00Z" },
      ),
    );

    // The game's records: the best team total and the best single score.
    await page.reload();
    await expect(rubric).toBeVisible();
    const teamMark = rubric
      .getByRole("listitem")
      .filter({ hasText: "Plus grand score d'équipe" });
    await expect(teamMark).toContainText(label(a, c));
    await expect(teamMark).toContainText("167 pts");
    const ownMark = rubric
      .getByRole("listitem")
      .filter({ hasText: "Plus grand score individuel en équipe" });
    await expect(ownMark).toContainText(a);
    await expect(ownMark).toContainText("105 pts");
    // The holder is named once: the detail lists only his teammate.
    await expect(ownMark).toContainText(`avec ${c},`);
    await expect(ownMark).not.toContainText(label(a, c));

    // A classic duel too, so that a is on offer in the presence filter.
    games.push(
      await seedParty(admin, bgId, [
        { playerId: idOf(a), score: 30, isWinner: true },
        { playerId: idOf(b), score: 20, isWinner: false },
      ]),
    );

    // The stats: the section, each player's parties and wins.
    await page.goto("/stats");
    await expect(page.getByText("Classement des joueurs")).toBeVisible();
    const section = page.getByRole("region", { name: "En équipe" });
    await expect(section).toBeVisible();
    const row = (player: string) =>
      section.getByRole("row").filter({
        has: page.getByRole("rowheader", { name: player, exact: true }),
      });
    // Parties, then Victoires.
    await expect(row(a).getByRole("cell")).toHaveText(["2", "2"]);
    await expect(row(b).getByRole("cell")).toHaveText(["2", "1"]);

    // Narrowed to a by the Joueurs tab's presence filter: a's line only, the
    // duos and the best team score that count a.
    const presence = page.getByRole("button", {
      name: "Ouvrir la liste : Avec les joueurs",
      exact: true,
    });
    await presence.click();
    await page.getByRole("button", { name: a, exact: true }).click();
    await presence.click();
    await expect(row(a)).toHaveCount(1);
    await expect(row(b)).toHaveCount(0);
    const duos = section.getByRole("list", { name: "Meilleurs duos" });
    await expect(duos.getByRole("listitem")).toHaveCount(2);
    await expect(
      duos.getByRole("listitem").filter({ hasText: label(a, c) }),
    ).toContainText("1 victoire sur 1 partie");
    await expect(
      duos.getByRole("listitem").filter({ hasText: label(a, b) }),
    ).toContainText("1 victoire sur 1 partie");
    await expect(
      section
        .getByRole("list", { name: "Meilleur score d'équipe" })
        .getByRole("listitem")
        .filter({ hasText: name }),
    ).toContainText("167 pts");

    // The game unticked in « Jeux pris en compte »: its parties in teams leave
    // the section too — lines, duos and best team score.
    const kept = page.getByRole("button", {
      name: "Ouvrir la liste : Jeux pris en compte",
      exact: true,
    });
    await kept.click();
    await page.getByRole("button", { name, exact: true }).click();
    await kept.click();
    await expect(row(a)).toHaveCount(0);
    await expect(row(b)).toHaveCount(0);
    await expect(
      section.getByRole("listitem").filter({ hasText: label(a, c) }),
    ).toHaveCount(0);
    await expect(
      section.getByRole("listitem").filter({ hasText: name }),
    ).toHaveCount(0);

    // Ticked again, it is back.
    await kept.click();
    await page.getByRole("button", { name, exact: true }).click();
    await kept.click();
    await expect(
      section.getByRole("listitem").filter({ hasText: name }),
    ).toContainText("167 pts");

    // The section stays under the Jeux tab, whole again there.
    await page.getByRole("button", { name: "Jeux", exact: true }).click();
    await expect(section).toBeVisible();
    await expect(row(b).getByRole("cell")).toHaveText(["2", "1"]);
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});

test("a game played only in teams can be unticked out of the team section", async ({
  page,
}) => {
  const admin = adminClient();
  const stamp = Date.now().toString(36);
  const scoring = {
    timing: "final",
    entry: "total",
    winCondition: { type: "highest" },
  } as const;
  const classicName = `E2E Classique ${stamp}`;
  const teamsName = `E2E Que en équipes ${stamp}`;
  const classicId = await seedBoardgame(admin, {
    name: classicName,
    minPlayers: 2,
    maxPlayers: 5,
    scoring,
  });
  const teamsId = await seedBoardgame(admin, {
    name: teamsName,
    minPlayers: 2,
    maxPlayers: 5,
    scoring,
    teamFormats: TEAM_FORMATS,
  });
  const players = await seedPlayers(4);
  const [a, b] = players;
  const idOf = await playerIds(players);
  const games: string[] = [];

  try {
    // A classic duel on one game, a party in teams — and nothing else — on
    // the other.
    games.push(
      await seedParty(admin, classicId, [
        { playerId: idOf(a), score: 30, isWinner: true },
        { playerId: idOf(b), score: 20, isWinner: false },
      ]),
    );
    games.push(
      await seedParty(
        admin,
        teamsId,
        inTeams(idOf, players, [105, 78, 62, 53]).map((s, seat) => ({
          ...s,
          isWinner: seat % 2 === 0,
        })),
        { mode: "teams" },
      ),
    );

    await page.goto("/stats");
    await expect(page.getByText("Classement des joueurs")).toBeVisible();
    const section = page.getByRole("region", { name: "En équipe" });
    const best = section.getByRole("listitem").filter({ hasText: teamsName });
    await expect(best).toContainText("167 pts");

    // The game played only in teams is on offer, and unticking it takes it
    // out of the section while the classic ranking stays as it was.
    const kept = page.getByRole("button", {
      name: "Ouvrir la liste : Jeux pris en compte",
      exact: true,
    });
    await kept.click();
    await page.getByRole("button", { name: teamsName, exact: true }).click();
    await kept.click();
    await expect(best).toHaveCount(0);
    await expect(
      section.getByRole("row").filter({
        has: page.getByRole("rowheader", { name: a, exact: true }),
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("listitem").filter({ hasText: a }).first(),
    ).toBeVisible();

    // Only the game played in teams ticked — every classic game out: the
    // ranking has nothing to rank and says so, while the section keeps it.
    await kept.click();
    await page
      .getByRole("button", { name: "Tout décocher", exact: true })
      .click();
    await page.getByRole("button", { name: teamsName, exact: true }).click();
    await kept.click();
    await expect(
      page.getByText(
        "Aucune partie classique dans les jeux cochés : le classement est vide.",
      ),
    ).toBeVisible();
    await expect(page.getByText("Classement des joueurs")).toHaveCount(0);
    await expect(page.getByText("Aucun jeu sélectionné.")).toHaveCount(0);
    await expect(best).toContainText("167 pts");
    await expect(page.getByText("Avec les joueurs")).toBeVisible();
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [classicId, teamsId],
      playerNames: players,
    });
  }
});

test("a page of parties in teams only still filters its team section", async ({
  page,
}) => {
  const admin = adminClient();
  const stamp = Date.now().toString(36);
  const scoring = {
    timing: "final",
    entry: "total",
    winCondition: { type: "highest" },
  } as const;
  const firstName = `E2E Équipes A ${stamp}`;
  const secondName = `E2E Équipes B ${stamp}`;
  const boardgames = await Promise.all(
    [firstName, secondName].map(name =>
      seedBoardgame(admin, {
        name,
        minPlayers: 2,
        maxPlayers: 5,
        scoring,
        teamFormats: TEAM_FORMATS,
      }),
    ),
  );
  const players = await seedPlayers(8);
  const idOf = await playerIds(players);
  const firstTable = players.slice(0, 4);
  const secondTable = players.slice(4);
  const games: string[] = [];

  try {
    for (const [index, table] of [firstTable, secondTable].entries()) {
      games.push(
        await seedParty(
          admin,
          boardgames[index],
          inTeams(idOf, table, [105, 78, 62, 53]).map((s, seat) => ({
            ...s,
            isWinner: seat % 2 === 0,
          })),
          { mode: "teams" },
        ),
      );
    }

    // Every other finished party left out of what the page reads: the base
    // holds classic parties from other journeys, and this page is the one a
    // table that has only ever played in teams sees.
    await page.route("**/rest/v1/games?*", async route => {
      const url = decodeURIComponent(route.request().url());

      if (!url.includes("game_phases(")) {
        await route.continue();

        return;
      }

      const response = await route.fetch();
      const rows = (await response.json()) as Array<{
        mode: string;
        boardgame_id: string;
      }>;

      await route.fulfill({
        response,
        json: rows.filter(
          r => r.mode === "teams" && boardgames.includes(r.boardgame_id),
        ),
      });
    });

    await page.goto("/stats");
    const section = page.getByRole("region", { name: "En équipe" });
    const bestOf = (name: string) =>
      section.getByRole("listitem").filter({ hasText: name });
    await expect(bestOf(firstName)).toContainText("167 pts");
    await expect(bestOf(secondName)).toContainText("167 pts");
    // No individual stat, so no tab — but the two filters are there.
    await expect(
      page.getByRole("button", { name: "Joueurs", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText("Classement des joueurs")).toHaveCount(0);

    // « Jeux pris en compte »: the second game unticked leaves the section.
    const keptGames = page.getByRole("button", {
      name: "Ouvrir la liste : Jeux pris en compte",
      exact: true,
    });
    await keptGames.click();
    await page.getByRole("button", { name: secondName, exact: true }).click();
    await keptGames.click();
    await expect(bestOf(secondName)).toHaveCount(0);
    await expect(bestOf(firstName)).toBeVisible();

    // Back in, then « Avec les joueurs »: someone of the second table only.
    await keptGames.click();
    await page.getByRole("button", { name: secondName, exact: true }).click();
    await keptGames.click();
    await expect(bestOf(secondName)).toBeVisible();
    const withPlayers = page.getByRole("button", {
      name: "Ouvrir la liste : Avec les joueurs",
      exact: true,
    });
    await withPlayers.click();
    await page
      .getByRole("button", { name: secondTable[0], exact: true })
      .click();
    await withPlayers.click();
    await expect(bestOf(firstName)).toHaveCount(0);
    await expect(bestOf(secondName)).toBeVisible();

    // Every game unticked: the section blames the games, not the players.
    await keptGames.click();
    await page
      .getByRole("button", { name: "Tout décocher", exact: true })
      .click();
    await keptGames.click();
    await expect(
      section.getByText("Aucune partie en équipe pour ces jeux."),
    ).toBeVisible();
    await expect(section.getByText("pour ces joueurs")).toHaveCount(0);
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames,
      playerNames: players,
    });
    // The page re-reads its games whenever some change, so a read may be in
    // flight here: left alone, the handler above would outlive the test, and
    // its fetch, cut short, would fail this one or the next.
    await page.unrouteAll({ behavior: "wait" });
  }
});
