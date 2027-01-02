import { draftKeys, resumedNotice } from "./utils/draft";
import { leaveScoreSheet, openScoreSheet } from "./utils/end-of-game";
import { fillLine, sheetScoring, withParty } from "./utils/party";
import { stagePoints } from "./utils/stage-prompt";
import {
  adminClient,
  dropSeeded,
  playerIds,
  seedBoardgame,
  seedParty,
  seedPlayers,
} from "./utils/supabase";
import { expect, type Page, test } from "./utils/test";
import { released, reloadFromBanner, showBanner } from "./utils/update-banner";
import { pickOnWheel } from "./utils/wheel";

/**
 * Points being counted, through a reload (full-suite only — untagged): what the
 * table typed is still there when the count is opened again, and gone once the
 * party is in the books or the count cancelled.
 */

const JETONS = { key: "jetons", label: "Le plus de jetons", source: "ask" };

const TOTALS = {
  timing: "final",
  entry: "total",
  winCondition: { type: "highest" },
};

/** A release comes out, and the table takes it from the banner. */
async function takeRelease(page: Page): Promise<void> {
  await released(page);
  await showBanner(page);
  await reloadFromBanner(page);
}

/** « Total final », then the reveal up to the leaders, who are level. */
async function revealTie(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Total final" }).click();
  await page.getByRole("button", { name: "Afficher" }).click();
  await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Départager" }).click();
}

test("keeps a category sheet until the party is in the books", async ({
  page,
}) => {
  const scoring = sheetScoring(
    [
      { key: "points", label: "Points" },
      { key: "bonus", label: "Bonus" },
    ],
    [JETONS],
  );

  await withParty(page, "Brouillon", scoring, async ({ players }) => {
    const first = page.getByLabel(`Points — ${players[0]}`);
    const bonus = page.getByLabel(`Bonus — ${players[0]}`);

    // Half the sheet, then a new version.
    await openScoreSheet(page, "Compter les points");
    await fillLine(page, "Points", players, [10, 10, 4]);
    await takeRelease(page);

    await openScoreSheet(page, "Compter les points");
    await expect(resumedNotice(page)).toBeVisible();
    await expect(first).toHaveValue("10");
    await expect(bonus).toHaveValue("");

    // Handed in on a tie: nothing is recorded yet, so nothing is let go of.
    await fillLine(page, "Bonus", players, [1, 1, 0]);
    await revealTie(page);
    await takeRelease(page);

    await openScoreSheet(page, "Compter les points");
    await expect(first).toHaveValue("10");
    await expect(bonus).toHaveValue("1");

    await revealTie(page);
    await page.getByLabel(`Le plus de jetons — ${players[1]}`).fill("5");
    await page.getByLabel(`Le plus de jetons — ${players[0]}`).fill("2");
    const prompt = page.getByRole("dialog");
    await prompt.getByRole("button", { name: "Départager" }).click();
    await prompt.getByRole("button", { name: "Terminer" }).click();
    await page.getByRole("button", { name: "Voir les scores" }).click();
    await leaveScoreSheet(page);

    await expect.poll(() => draftKeys(page)).toEqual([]);
  });
});

test("empties a count that is cancelled", async ({ page }) => {
  const scoring = sheetScoring([{ key: "points", label: "Points" }], []);

  await withParty(page, "Annulé", scoring, async ({ players }) => {
    const first = page.getByLabel(`Points — ${players[0]}`);

    await openScoreSheet(page, "Compter les points");
    await first.fill("7");
    await expect.poll(() => draftKeys(page)).toHaveLength(1);
    await page.getByRole("button", { name: "Fermer", exact: true }).click();
    await expect.poll(() => draftKeys(page)).toEqual([]);

    await openScoreSheet(page, "Compter les points");
    await expect(first).toHaveValue("");
    await expect(resumedNotice(page)).toHaveCount(0);
  });
});

test("keeps the piles counted round the table", async ({ page }) => {
  const { data: splito } = await adminClient()
    .from("boardgames")
    .select("scoring")
    .eq("name", "Splito")
    .single();

  await withParty(
    page,
    "Tas",
    splito?.scoring,
    async ({ players }) => {
      const pile = page.getByRole("button", {
        name: `Tas entre ${players[0]} et ${players[1]}`,
      });

      // Selecting a pile seeds it at 6.
      await openScoreSheet(page, "Compter les points");
      await pile.click();
      await page
        .getByRole("button", { name: "Ajouter un point au tas" })
        .click();
      await expect(pile).toHaveText("7");
      await takeRelease(page);

      await openScoreSheet(page, "Compter les points");
      await expect(resumedNotice(page)).toBeVisible();
      await expect(pile).toHaveText("7");
      await expect(page.getByText("Encore 2 tas à compter")).toBeVisible();
    },
    { turnMode: "simultaneous" },
  );
});

test("keeps the totals typed, until the party ends without this screen", async ({
  page,
}) => {
  await withParty(
    page,
    "Totaux",
    TOTALS,
    async ({ admin, players, gameId }) => {
      const first = page.getByLabel(`Score de ${players[0]}`);

      await openScoreSheet(page, "Entrer les scores");
      await first.fill("12");
      await page.getByLabel(`Score de ${players[1]}`).fill("30");
      await takeRelease(page);

      await openScoreSheet(page, "Entrer les scores");
      await expect(resumedNotice(page)).toBeVisible();
      await expect(first).toHaveValue("12");
      await expect(page.getByLabel(`Score de ${players[2]}`)).toHaveValue("");

      // The phone is elsewhere when another one hands the party in.
      await page.goto("/games");
      await expect.poll(() => draftKeys(page)).toHaveLength(1);
      await admin
        .from("games")
        .update({ status: "ended", ended_at: new Date().toISOString() })
        .eq("id", gameId);
      await page.goto(`/games/${gameId}/play`);

      await expect(page.getByText("Partie terminée")).toBeVisible();
      await expect.poll(() => draftKeys(page)).toEqual([]);
    },
  );
});

test("keeps the winner being named", async ({ page }) => {
  await withParty(
    page,
    "Gagnant",
    undefined,
    async ({ players }) => {
      const open = page.getByRole("button", { name: "Terminer la partie" });
      const winner = page.getByRole("button", {
        name: `🏆 ${players[1]}`,
        exact: true,
      });

      await open.click();
      await page.getByRole("button", { name: players[1], exact: true }).click();
      await takeRelease(page);

      await open.click();
      await expect(resumedNotice(page)).toBeVisible();
      await expect(winner).toBeVisible();

      await page.getByRole("button", { name: "Annuler", exact: true }).click();
      await open.click();
      await expect(winner).toHaveCount(0);
      await expect(resumedNotice(page)).toHaveCount(0);
    },
    { isTimed: false },
  );
});

test("keeps a manche's points until they are written down", async ({
  page,
}) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const [first, second] = players;
  const games: string[] = [];

  try {
    const { data: odin } = await admin
      .from("boardgames")
      .select("id")
      .eq("name", "Odin")
      .single();
    const idOf = await playerIds(players);
    const party = await seedParty(
      admin,
      odin?.id as string,
      players.map(name => ({ playerId: idOf(name), score: null })),
      { ongoing: true, stage: 1 },
    );
    games.push(party);

    const close = (manche: number) =>
      page.getByRole("button", { name: `Fin de la manche ${manche} →` });
    const prompt = (manche: number) =>
      page.getByRole("dialog", { name: `Points de la manche ${manche}` });

    await page.goto(`/games/${party}/play`);
    await close(1).click();
    await stagePoints(prompt(1), second).fill("6");
    await takeRelease(page);

    await close(1).click();
    await expect(resumedNotice(page)).toBeVisible();
    await expect(stagePoints(prompt(1), second)).toHaveValue("6");
    await expect(stagePoints(prompt(1), first)).toHaveValue("0");

    await prompt(1).getByRole("button", { name: "Valider" }).click();
    await page
      .getByRole("dialog", { name: "Fin de la manche 1" })
      .getByRole("button", { name: "Manche 2" })
      .click();
    await expect.poll(() => draftKeys(page)).toEqual([]);

    // Cancelled, nothing of it comes back.
    await close(2).click();
    await stagePoints(prompt(2), first).fill("3");
    await prompt(2).getByRole("button", { name: "Annuler" }).click();
    await close(2).click();
    await expect(stagePoints(prompt(2), first)).toHaveValue("0");
    await expect(resumedNotice(page)).toHaveCount(0);
  } finally {
    await dropSeeded(admin, { games, playerNames: players });
  }
});

test("keeps what the bets of a donne paid", async ({ page }) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const [first] = players;
  const games: string[] = [];
  let bgId: string | null = null;

  try {
    bgId = await seedBoardgame(admin, {
      name: `E2E Paris ${Date.now().toString(36)}`,
      minPlayers: 2,
      isTimed: false,
      scoring: { ...TOTALS, allowNegative: true },
      stages: {
        label: "Donne",
        advance: "manual",
        count: 2,
        bet: {
          win: 10,
          hedgedWin: 5,
          missPerTrick: 5,
          tricks: 10,
          hedgeLabel: "Jeton Sécurité",
        },
      },
    });
    const idOf = await playerIds(players);
    const party = await seedParty(
      admin,
      bgId,
      players.map(name => ({ playerId: idOf(name), score: null })),
      { ongoing: true, stage: 1 },
    );
    games.push(party);

    const close = page.getByRole("button", { name: "Fin de la donne 1 →" });
    const prompt = page.getByRole("dialog", { name: "Points de la donne 1" });
    const line = prompt.getByRole("listitem").filter({ hasText: first });
    const hedge = line.getByRole("button", { name: "Jeton Sécurité" });

    await page.goto(`/games/${party}/play`);
    await close.click();
    await hedge.click();
    await line
      .getByRole("button", { name: new RegExp(`^${first}, donne 1 :`) })
      .click();
    await pickOnWheel(prompt, 5);
    await takeRelease(page);

    await close.click();
    await expect(resumedNotice(page)).toBeVisible();
    await expect(
      line.getByRole("button", { name: `${first}, donne 1 : 5 points` }),
    ).toBeVisible();
    await expect(hedge).toHaveAttribute("aria-pressed", "true");
  } finally {
    await dropSeeded(admin, {
      games,
      boardgames: [bgId],
      playerNames: players,
    });
  }
});
