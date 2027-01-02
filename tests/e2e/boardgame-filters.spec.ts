import {
  adminClient,
  dropSeeded,
  playerIds,
  seedBoardgame,
  seedParty,
  seedPlayers,
  seedTurns,
} from "./utils/supabase";
import { expect, type Page, test } from "./utils/test";

/**
 * Finding a game on the shelf: by name, by who can play it, and in the order
 * the group's own parties give.
 */

/** Taps one choice of a picker of the filter panel. */
async function pick(page: Page, picker: string, choice: string) {
  await page
    .getByLabel(picker, { exact: true })
    .getByRole("button", { name: choice, exact: true })
    .click();
}

test("finds a game by name, players, type, duration and order", async ({
  page,
}) => {
  const admin = adminClient();
  const stamp = Date.now().toString(36);
  const prefix = `E2E Tri ${stamp}`;
  const games: string[] = [];
  const parties: string[] = [];
  const players = await seedPlayers(2);
  // The seeded games only: the shelf also holds the real catalogue.
  const rows = page.getByRole("listitem").filter({ hasText: prefix });

  /** Remembered as soon as it exists, so a seed failing later leaves none. */
  async function seed(fields: Parameters<typeof seedBoardgame>[1]) {
    const id = await seedBoardgame(admin, fields);

    games.push(id);

    return id;
  }

  try {
    const timed = await seed({
      name: `${prefix} Éclair`,
      minPlayers: 2,
      maxPlayers: 5,
    });
    await seed({
      name: `${prefix} Coop`,
      minPlayers: 2,
      maxPlayers: 4,
      kind: "cooperative",
      avgDurationMin: 90,
    });
    await seed({
      name: `${prefix} Équipes`,
      minPlayers: 4,
      maxPlayers: 8,
      avgDurationMin: 20,
      teamFormats: [
        {
          players: 4,
          maxPlayers: 8,
          teams: 2,
          alternateSeats: false,
          uneven: true,
          teamsOnly: true,
        },
      ],
    });
    await seed({
      name: `${prefix} Mystère`,
      minPlayers: 2,
      maxPlayers: 5,
    });

    const retired = await seed({
      name: `${prefix} Rangé`,
      avgDurationMin: 15,
    });

    await admin
      .from("boardgames")
      .update({ is_active: false })
      .eq("id", retired);

    // Two timed parties, one of them in teams: 40 and 50 minutes.
    const idOf = await playerIds(players);

    for (const [mode, durationS] of [
      ["classic", 2400],
      ["teams", 3000],
    ] as const) {
      const party = await seedParty(
        admin,
        timed,
        players.map((name, seat) => ({
          playerId: idOf(name),
          score: null,
          ...(mode === "teams" ? { team: seat + 1 } : {}),
        })),
        { mode, endedAt: "2026-03-05T12:00:00Z" },
      );
      parties.push(party);
      await seedTurns(admin, party, [
        { playerId: idOf(players[0]), round: 1, turnNo: 1, durationS },
      ]);
    }

    await page.goto("/boardgames");
    await page.getByRole("button", { name: "Rechercher un jeu" }).click();
    const search = page.getByPlaceholder("Nom du jeu");

    // Neither case nor accents count.
    await search.fill(`${stamp} eclair`);

    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("~45 min");

    // Found alone, the deactivated one is shown straight away.
    await search.fill(`${stamp} range`);

    await expect(rows).toHaveText([/Rangé/]);

    // Among others, it stays folded under its own heading.
    await search.fill(prefix.toLowerCase());

    await expect(rows).toHaveCount(4);
    await expect(
      page.getByRole("heading", { name: "Jeux actifs · 4" }),
    ).toBeVisible();
    await expect(page.getByText("Désactivés · 1")).toBeVisible();

    await page.getByRole("button", { name: "Filtrer les jeux" }).click();
    await pick(page, "Nombre de joueurs", "5");

    await expect(rows).toHaveText([/Éclair/, /Équipes/, /Mystère/]);
    await expect(
      page.getByRole("heading", { name: "Jeux actifs · 3" }),
    ).toBeVisible();
    await expect(page.getByText(/Désactivés ·/)).toHaveCount(0);
    await expect(page.getByText("3 jeux affichés.")).toBeVisible();

    await pick(page, "Nombre de joueurs", "Tous");

    await pick(page, "Type", "Coopératif");

    await expect(rows).toHaveText([/Coop/]);

    await pick(page, "Type", "En équipes");

    await expect(rows).toHaveText([/Équipes/]);

    await pick(page, "Type", "Tous");

    await pick(page, "Durée", "30–60 min");

    await expect(rows).toHaveText([/Éclair/]);
    await expect(
      page.getByText("1 jeu sans durée connue est masqué."),
    ).toBeVisible();

    await page.getByRole("button", { name: "Tout effacer" }).click();

    await page.getByText("Désactivés · 1").click();
    await pick(page, "Trier par", "Les plus joués");

    await expect(rows).toHaveText([
      /Éclair.*2 parties/,
      /Coop.*jamais joué/,
      /Équipes/,
      /Mystère/,
      /Rangé/,
    ]);

    await pick(page, "Trier par", "Pas joués depuis longtemps");

    await expect(rows).toHaveText([
      /Coop/,
      /Équipes/,
      /Mystère/,
      /Éclair.*dernière partie le 05\/03\/2026/,
      /Rangé/,
    ]);

    await search.fill(`${prefix} introuvable`);

    await expect(page.getByText("Aucun jeu ne correspond.")).toBeVisible();

    await page.getByRole("button", { name: "Effacer les filtres" }).click();

    await expect(search).toHaveCount(0);
    await expect(rows.filter({ hasText: "Éclair" })).toHaveCount(1);
  } finally {
    await dropSeeded(admin, {
      games: parties,
      boardgames: games,
      playerNames: players,
    });
  }
});
