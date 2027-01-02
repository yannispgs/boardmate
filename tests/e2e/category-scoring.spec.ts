import {
  backToGames,
  leaveScoreSheet,
  openScoreSheet,
} from "./utils/end-of-game";
import { confirmLaunch, funnelToRecap } from "./utils/funnel";
import {
  adminClient,
  dropSeeded,
  seedCascadiaClone,
  seedPlayers,
} from "./utils/supabase";
import { expect, test } from "./utils/test";

/**
 * Category scoring end to end (full-suite only — untagged): play the seeded
 * Cascadia, enter each player's per-category points at the end, compute the
 * total, reveal the ranking last→first, and land on the filled scoresheet.
 */
test("scores a category game and reveals the final ranking", async ({
  page,
}) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const gameName = `E2E Cat ${Date.now().toString(36)}`;
  let boardgameId: string | null = null;
  let gameId: string | null = null;

  try {
    boardgameId = await seedCascadiaClone(admin, gameName);

    await funnelToRecap(page, players, undefined, gameName);
    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmLaunch(page);

    // Open the end-of-game scoresheet.
    await openScoreSheet(page, "Compter les points");

    // "Total final" stays disabled until every cell holds a number.
    const submit = page.getByRole("button", { name: "Total final" });
    await expect(submit).toBeDisabled();

    // Unlike the other modals, an outside click must NOT close the scoresheet —
    // a misclick would throw away everything typed so far.
    await page.getByRole("dialog").click({ position: { x: 5, y: 5 } });
    await expect(submit).toBeVisible();

    // Fill every category for both players (0 by default), then the meaningful
    // ones. Ours is a plain animal; Forêt is a ranked biome (1st: +3, 2nd: +1).
    const cats = [
      "Ours",
      "Buse",
      "Renard",
      "Wapiti",
      "Saumon",
      "Forêt",
      "Montagne",
      "Prairie",
      "Marais",
      "Rivière",
      "Pommes de pin",
    ];
    for (const name of players) {
      for (const cat of cats) {
        await page.getByLabel(`${cat} — ${name}`).fill("0");
      }
    }
    await page.getByLabel(`Ours — ${players[0]}`).fill("10");
    await page.getByLabel(`Forêt — ${players[0]}`).fill("15");
    await page.getByLabel(`Ours — ${players[1]}`).fill("3");
    await page.getByLabel(`Forêt — ${players[1]}`).fill("5");

    await expect(submit).toBeEnabled();
    await submit.click();

    // Reveal opens empty: "Afficher" shows last place, "Suivant" the winner.
    await expect(page.getByText("Classement final")).toBeVisible();
    await page.getByRole("button", { name: "Afficher" }).click();
    await page.getByRole("button", { name: "Suivant" }).click();
    await page.getByRole("button", { name: "Voir les scores" }).click();

    // The scoresheet folds the biome placement bonus into each total:
    // player 0 = 10 + 15 + 3 (wins forêt) = 28.
    await expect(page.getByText("Feuille de scores")).toBeVisible();
    await expect(page.getByText("Bonus classement")).toBeVisible();
    await expect(page.getByText("28", { exact: true })).toBeVisible();

    // The sheet no longer dead-ends on the games list: it hands over to the
    // screen every other game ends on, and the evening's figures are one tap
    // from there.
    await leaveScoreSheet(page);

    await expect(
      page.getByRole("button", { name: "Voir les statistiques ↓" }),
    ).toBeVisible();

    // A party of this game is a whole evening, not one deal: its boardgame says
    // nothing about chaining, so the way out is the games list and nothing else.
    await expect(
      page.getByRole("button", { name: "Enchaîner une nouvelle partie" }),
    ).toHaveCount(0);

    await backToGames(page);
  } finally {
    await dropSeeded(admin, {
      games: [gameId],
      boardgames: [boardgameId],
      playerNames: players,
    });
  }
});
