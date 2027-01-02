import { resumedNotice } from "./utils/draft";
import { stopGame } from "./utils/end-of-game";
import { confirmLaunch, funnelToRecap } from "./utils/funnel";
import { adminClient, dropSeeded, seedPlayers } from "./utils/supabase";
import { expect, type Page, test } from "./utils/test";

/**
 * Cerbère, a game won by a camp (full-suite only — untagged): which camp, then
 * how it ended for each player. The winners follow, and whoever joined Cerbère
 * too late to play a turn for it is teased on the end screen.
 */

const CERBERE = "Cerbère";
const ADVENTURERS = "Les aventuriers";
const HOUNDS = "Les Cerbères";
const LATE = "Cerbère de la dernière heure";

/** One player's fate, tapped among those on offer. */
async function meet(page: Page, name: string, fate: string): Promise<void> {
  await page
    .getByRole("group", { name: `Sort de ${name}` })
    .getByRole("button", { name: fate, exact: true })
    .click();
}

/** What the books say of the players, in the order of `names`. */
async function endingOf(names: string[]) {
  const { data } = await adminClient()
    .from("game_players")
    .select("game_id, is_winner, end_fate, player:players!inner(name)")
    .in("player.name", names);

  return names.map(name => {
    const seat = data?.find(
      s => (s.player as unknown as { name: string }).name === name,
    );

    return [seat?.is_winner, seat?.end_fate];
  });
}

/** A party of Cerbère launched by three players, dropped afterwards. */
async function withCerbere(
  page: Page,
  scenario: (players: string[]) => Promise<void>,
): Promise<void> {
  const players = await seedPlayers(3);
  let gameId: string | null = null;

  try {
    await funnelToRecap(page, players, undefined, CERBERE);
    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmLaunch(page);
    await scenario(players);
  } finally {
    await dropSeeded(adminClient(), {
      games: [gameId],
      playerNames: players,
    });
  }
}

test("teases the Cerbère of the last hour, who wins all the same", async ({
  page,
}) => {
  await withCerbere(page, async players => {
    const [first, late, caught] = players;
    const open = page.getByRole("button", { name: "Désigner le camp gagnant" });
    const finish = page.getByRole("button", { name: "Terminer", exact: true });

    await stopGame(page);
    await open.click();

    // No fate is on offer before a camp is named, nor the party recordable
    // before everybody has one.
    await expect(page.getByRole("group", { name: /^Sort de/ })).toHaveCount(0);
    await page.getByRole("button", { name: HOUNDS, exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Échappé", exact: true }),
    ).toHaveCount(0);
    await meet(page, first, CERBERE);
    await meet(page, late, LATE);
    await expect(finish).toBeDisabled();

    // What was answered outlives a reload.
    await page.reload();
    await open.click();
    await expect(resumedNotice(page)).toBeVisible();
    await meet(page, caught, "Perdu");
    await finish.click();

    await expect(page.getByText("Partie terminée !")).toBeVisible();
    await expect(
      page.getByText("Victoire des Cerbères", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(`Bravo ${first} et ${late}`)).toBeVisible();
    await expect(page.getByText("Victoire partagée")).toHaveCount(0);

    // The tease, on the first screenful, then everybody's fate.
    const tease = page.getByTestId("camp-teases");

    await expect(tease).toContainText(late);
    await expect(tease).toBeInViewport();
    await expect(page.getByText(`${LATE} : ${late}`)).toBeVisible();
    await expect(page.getByText(`Perdu : ${caught}`)).toBeVisible();

    expect(await endingOf(players)).toEqual([
      [true, "cerberus"],
      [true, "late_cerberus"],
      [false, "lost"],
    ]);
  });
});

test("crowns the adventurers who got away, and teases nobody", async ({
  page,
}) => {
  await withCerbere(page, async players => {
    const [escaped, hound, left] = players;
    const finish = page.getByRole("button", { name: "Terminer", exact: true });

    await stopGame(page);
    await page
      .getByRole("button", { name: "Désigner le camp gagnant" })
      .click();
    await page.getByRole("button", { name: ADVENTURERS, exact: true }).click();
    await expect(
      page.getByRole("button", { name: LATE, exact: true }),
    ).toHaveCount(0);
    await meet(page, escaped, "Perdu");
    await meet(page, hound, CERBERE);
    await meet(page, left, "Perdu");

    // The boat leaves with somebody aboard, or not at all.
    await expect(
      page.getByText("Il faut au moins un joueur dans le camp vainqueur."),
    ).toBeVisible();
    await expect(finish).toBeDisabled();

    await meet(page, escaped, "Échappé");
    await finish.click();

    await expect(
      page.getByText("Victoire des aventuriers", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(`Bravo ${escaped}`)).toBeVisible();
    await expect(page.getByTestId("camp-teases")).toHaveCount(0);
    await expect(page.getByText(`Cerbère : ${hound}`)).toBeVisible();

    expect(await endingOf(players)).toEqual([
      [true, "escaped"],
      [false, "cerberus"],
      [false, "lost"],
    ]);
  });
});

test("says the whole table lost when Cerbère wins alone", async ({ page }) => {
  await withCerbere(page, async players => {
    const hint = page.getByText(
      "Un joueur dont la capture met fin à la partie a perdu.",
    );

    await stopGame(page);
    await page
      .getByRole("button", { name: "Désigner le camp gagnant" })
      .click();

    // A fate the other camp does not offer goes with the change of camp.
    await page.getByRole("button", { name: ADVENTURERS, exact: true }).click();
    await expect(hint).toHaveCount(0);
    await meet(page, players[0], "Échappé");
    await page.getByRole("button", { name: HOUNDS, exact: true }).click();
    await expect(hint).toBeVisible();

    for (const name of players) {
      await meet(page, name, "Perdu");
    }

    await page.getByRole("button", { name: "Terminer", exact: true }).click();
    await expect(
      page.getByText("Personne dans ce camp : toute la table perd."),
    ).toBeVisible();

    await page.goto("/games");
    await page.getByText(/^Terminées ·/).click();
    await expect(
      page.getByText(/😔 Toute la table perd/).first(),
    ).toBeVisible();
  });
});

test("records a party of Cerbère after the fact", async ({ page }) => {
  const players = await seedPlayers(3);
  const admin = adminClient();

  try {
    await page.goto("/games/finished");
    await page.getByRole("button", { name: CERBERE, exact: true }).click();

    for (const name of players) {
      await page.getByRole("button", { name, exact: true }).click();
    }

    const save = page.getByRole("button", { name: "Enregistrer la partie" });

    await page.getByRole("button", { name: HOUNDS, exact: true }).click();
    await meet(page, players[0], LATE);
    await meet(page, players[1], "Perdu");
    await expect(save).toBeDisabled();
    await meet(page, players[2], CERBERE);
    await save.click();
    await expect(page).toHaveURL(/\/games$/);

    expect(await endingOf(players)).toEqual([
      [true, "late_cerberus"],
      [false, "lost"],
      [true, "cerberus"],
    ]);

    // The list credits both winners, and the party opens on its own ending.
    await page.getByText(/^Terminées ·/).click();
    await page.getByText(`🏆 ${players[0]} et ${players[2]}`).click();
    await expect(
      page.getByText("Victoire des Cerbères", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("camp-teases")).toContainText(players[0]);
  } finally {
    const { data } = await admin
      .from("game_players")
      .select("game_id, player:players!inner(name)")
      .in("player.name", players);

    await dropSeeded(admin, {
      games: [...new Set((data ?? []).map(s => s.game_id as string))],
      playerNames: players,
    });
  }
});
