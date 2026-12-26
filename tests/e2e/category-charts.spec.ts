import { expect, test } from "@playwright/test";

import { adminClient, seedPlayers } from "./utils/supabase";

type Admin = ReturnType<typeof adminClient>;

/**
 * The Cascadia point-distribution charts in the stats (full-suite only —
 * untagged). Seeds a Cascadia game with a complete per-category breakdown, then
 * checks the donut + Globale/Animaux toggle on the Jeux tab and on a player's
 * detail. Only complete-breakdown games feed these charts.
 */
const FULL: Record<string, number> = {
  ours: 5,
  buse: 3,
  renard: 4,
  wapiti: 2,
  saumon: 6,
  foret: 7,
  montagne: 1,
  prairie: 5,
  marais: 3,
  riviere: 2,
  pommesDePin: 4,
};

const total = (b: Record<string, number>) =>
  Object.values(b).reduce((s, x) => s + x, 0);

/** The seeded players' ids, in the order of their names. */
async function playerIds(admin: Admin, names: string[]): Promise<string[]> {
  const { data } = await admin
    .from("players")
    .select("id, name")
    .in("name", names);

  return names.map(n => (data ?? []).find(p => p.name === n)?.id as string);
}

/** A boardgame's id by its name. */
async function boardgameId(admin: Admin, name: string): Promise<string> {
  const { data } = await admin
    .from("boardgames")
    .select("id")
    .eq("name", name)
    .single();

  return data?.id as string;
}

/**
 * An ended party of the game, the first player winning, each scored on the
 * breakdown given — played with the extension when one is named.
 */
async function seedParty(
  admin: Admin,
  game: string,
  players: Array<{ id: string; breakdown: Record<string, number> }>,
  extensionId?: string,
): Promise<string> {
  const { data } = await admin
    .from("games")
    .insert({
      boardgame_id: game,
      status: "ended",
      round: 1,
      turn: 1,
      ended_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  const id = data?.id as string;

  await admin.from("game_players").insert(
    players.map((p, i) => ({
      game_id: id,
      player_id: p.id,
      seat_order: i,
      is_winner: i === 0,
      score: total(p.breakdown),
      score_breakdown: p.breakdown,
    })),
  );

  if (extensionId) {
    await admin
      .from("game_extensions")
      .insert({ game_id: id, extension_id: extensionId });
  }

  return id;
}

test("charts the Cascadia point distribution in the stats", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(2);
  const ids = await playerIds(admin, names);
  let gameId: string | undefined;

  try {
    gameId = await seedParty(admin, await boardgameId(admin, "Cascadia"), [
      { id: ids[0], breakdown: FULL },
      { id: ids[1], breakdown: { ...FULL, ours: 1, saumon: 2 } },
    ]);

    await page.goto("/stats");

    // Jeux tab → Cascadia → the distribution chart + Globale/Animaux toggle.
    await page.getByRole("button", { name: "Jeux", exact: true }).click();
    await page.getByRole("button", { name: "Cascadia", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Répartition des points" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Globale" })).toBeVisible();

    // Toggle to the animal detail → an animal appears in the legend.
    await page.getByRole("button", { name: "Animaux" }).click();
    await expect(page.getByText("Ours", { exact: true })).toBeVisible();

    // Joueurs tab → a player's detail carries the same chart.
    await page.getByRole("button", { name: "Joueurs", exact: true }).click();
    await page.getByRole("button", { name: names[0] }).first().click();
    await expect(page.getByRole("button", { name: "Globale" })).toBeVisible();
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", names);
  }
});

test("charts the lines an extension adds next to those it takes away", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(2);
  const ids = await playerIds(admin, names);
  const darwin = await boardgameId(admin, "Sur les traces de Darwin");
  const { data: correspondances } = await admin
    .from("extensions")
    .select("id")
    .eq("name", "Sur les traces de Darwin - Correspondances")
    .single();
  const base = {
    decouvertes: 4,
    cartographie: 6,
    publications: 5,
    theories: 8,
  };
  const gameIds: string[] = [];
  // An extension the table no longer offers: its line must stay charted for
  // the parties played with it.
  const retiredLine = `Ligne retirée ${Date.now()}`;
  const { data: retired } = await admin
    .from("extensions")
    .insert({
      base_game_id: darwin,
      name: `Darwin - retirée ${Date.now()}`,
      is_active: false,
      scoring_delta: {
        appendSheet: [{ key: "ligneRetiree", label: retiredLine }],
      },
    })
    .select("id")
    .single();

  try {
    // A base party (scored on the Darwin pawn) and a Correspondances one
    // (scored on the discovery tokens instead).
    gameIds.push(
      await seedParty(admin, darwin, [
        { id: ids[0], breakdown: { ...base, pionDarwin: 2 } },
        { id: ids[1], breakdown: { ...base, pionDarwin: 0 } },
      ]),
      await seedParty(
        admin,
        darwin,
        [
          { id: ids[0], breakdown: { ...base, jetonsDecouverte: 9 } },
          { id: ids[1], breakdown: { ...base, jetonsDecouverte: 3 } },
        ],
        correspondances?.id,
      ),
      await seedParty(
        admin,
        darwin,
        [
          { id: ids[0], breakdown: { ...base, ligneRetiree: 5 } },
          { id: ids[1], breakdown: { ...base, ligneRetiree: 1 } },
        ],
        retired?.id,
      ),
    );

    await page.goto("/stats");

    // Jeux tab → Darwin: both lines are charted, each over its own parties.
    await page.getByRole("button", { name: "Jeux", exact: true }).click();
    await page
      .getByRole("button", { name: "Sur les traces de Darwin", exact: true })
      .click();
    await expect(page.getByText("Pion Darwin", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Jetons découverte", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(retiredLine, { exact: true })).toBeVisible();

    // Compared player by player, each total is their mean score — 25, 32 and
    // 28 make 28 pts, not the 39 of the extra lines' means added up.
    const presence = page.getByRole("button", {
      name: "Ouvrir la liste : Avec les joueurs",
    });

    await presence.click();
    await page.getByRole("button", { name: names[0], exact: true }).click();
    await page.getByRole("button", { name: names[1], exact: true }).click();
    // Close the dropdown so its own list items don't shadow the bars.
    await presence.click();
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: names[0] })
        .filter({ hasText: "pts" }),
    ).toContainText("28 pts");
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: names[1] })
        .filter({ hasText: "pts" }),
    ).toContainText("24 pts");

    // A player's detail charts the extensions' lines too.
    await page.getByRole("button", { name: "Joueurs", exact: true }).click();
    await page.getByRole("button", { name: names[0] }).first().click();
    await expect(
      page.getByText("Jetons découverte", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(retiredLine, { exact: true })).toBeVisible();
  } finally {
    await admin.from("games").delete().in("id", gameIds);
    await admin
      .from("extensions")
      .delete()
      .eq("id", retired?.id as string);
    await admin.from("players").delete().in("name", names);
  }
});
