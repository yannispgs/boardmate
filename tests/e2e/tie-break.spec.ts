import { expect, type Locator, type Page, test } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openScoreSheet } from "./utils/end-of-game";
import { confirmLaunch, funnelToRecap } from "./utils/funnel";
import {
  adminClient,
  dropSeeded,
  seedBoardgame,
  seedPlayers,
} from "./utils/supabase";

/**
 * Games that end level, and the two places the table gets asked to separate the
 * leaders (full-suite only — untagged).
 *
 * Where the app adds the points up itself, the ex æquo is news: it must stay
 * secret until the reveal climbs to the place the leaders share, and the game's
 * own rule is asked for there. Where the table typed the totals in, it already
 * knows — there is no reveal at all, so the prompt opens over the score form
 * instead. Nothing is recorded before the leaders are separated, either way.
 */

/** The secondary rule both games are given, asked at the end. */
const JETONS = { key: "jetons", label: "Le plus de jetons", source: "ask" };

/** A party of three on a game of its own, launched and waiting to be scored. */
interface TiedParty {
  admin: SupabaseClient;
  players: string[];
  gameId: string;
}

/**
 * Seeds three players and a game scored as `scoring` says, plays the funnel to
 * the launched party, hands it to `scenario`, then drops all of it.
 */
async function withParty(
  page: Page,
  label: string,
  scoring: Readonly<Record<string, unknown>>,
  scenario: (party: TiedParty) => Promise<void>,
): Promise<void> {
  const admin = adminClient();
  const players = await seedPlayers(3);
  const name = `E2E ${label} ${Date.now().toString(36)}`;
  let boardgameId: string | null = null;
  let gameId: string | null = null;

  try {
    boardgameId = await seedBoardgame(admin, {
      name,
      roundLimit: null,
      scoring,
    });

    // Funnel: our game, no config, all three players.
    await funnelToRecap(page, players, undefined, name);
    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmLaunch(page);

    await scenario({ admin, players, gameId });
  } finally {
    await dropSeeded(admin, {
      games: [gameId],
      boardgames: [boardgameId],
      playerNames: players,
    });
  }
}

/** A sheet the app totals itself, `lines` on it, separated by `tieBreak`. */
function sheetScoring(
  lines: Array<{ key: string; label: string }>,
  tieBreak: ReadonlyArray<Readonly<Record<string, unknown>>>,
) {
  return {
    timing: "final",
    entry: "categories",
    winCondition: { type: "highest" },
    sheet: lines,
    tieBreak,
  };
}

/** Fills one line of a sheet (or of its correction) for every player, in seat order. */
async function fillLine(
  scope: Page | Locator,
  line: string,
  players: string[],
  values: number[],
): Promise<void> {
  for (const [i, name] of players.entries()) {
    await scope.getByLabel(`${line} — ${name}`).fill(String(values[i]));
  }
}

/** Each seat's recorded score and crown, in seat order. */
async function seatsOf(
  admin: SupabaseClient,
  gameId: string,
): Promise<Array<[number | null, boolean]>> {
  const { data } = await admin
    .from("game_players")
    .select("score, is_winner")
    .eq("game_id", gameId)
    .order("seat_order");

  return (data ?? []).map(r => [r.score, r.is_winner]);
}

/** The party's status and the tie-break it recorded. */
async function endedOf(admin: SupabaseClient, gameId: string) {
  const { data } = await admin
    .from("games")
    .select("status, tie_break")
    .eq("id", gameId)
    .single();

  return data;
}

/** The prompt sits on top of the reveal, so its own controls are scoped to it. */
async function enterJetons(page: Page, players: string[]): Promise<void> {
  const prompt = page.getByRole("dialog");

  await page.getByLabel(`Le plus de jetons — ${players[1]}`).fill("5");
  await page.getByLabel(`Le plus de jetons — ${players[0]}`).fill("2");
  await prompt.getByRole("button", { name: "Départager" }).click();
  await prompt.getByRole("button", { name: "Terminer" }).click();
}

test("keeps a tie for the win secret until the reveal reaches it", async ({
  page,
}) => {
  // Scored on a sheet the app totals itself, so the standings are the app's
  // to announce — hence the reveal.
  const scoring = sheetScoring(
    [
      { key: "points", label: "Points" },
      { key: "bonus", label: "Bonus" },
    ],
    [JETONS],
  );

  await withParty(page, "Tie", scoring, async ({ admin, players, gameId }) => {
    // Two players finish level in the lead, the third trails.
    await openScoreSheet(page, "Compter les points");
    await fillLine(page, "Bonus", players, [0, 0, 0]);
    await fillLine(page, "Points", players, [10, 10, 4]);

    // The sheet crowns nobody: it holds lines, not standings.
    await expect(page.getByText("🏆")).toHaveCount(0);
    await page.getByRole("button", { name: "Total final" }).click();

    // The reveal opens empty, then uncovers the last place only.
    await expect(page.getByText("Classement final")).toBeVisible();
    await page.getByRole("button", { name: "Afficher" }).click();
    await expect(page.getByText(`3ᵉ place · ${players[2]}`)).toBeVisible();
    await expect(page.getByText(/Égalité/)).toHaveCount(0);

    // Next step is the shared first place: the tie surfaces here, and only here.
    await page.getByRole("button", { name: "Suivant" }).click();
    await expect(page.getByText(/Égalité/)).toBeVisible();
    await expect(page.getByText("🏆", { exact: false })).toHaveCount(0);

    // The game's own rule is applied from the reveal itself.
    await page.getByRole("button", { name: "Départager" }).click();
    await enterJetons(page, players);

    // Back on the reveal, the winner is crowned and the game is recorded.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Voir les scores" }).click();

    await expect(page).toHaveURL(/\/games\/[0-9a-f-]+\/play$/);
    await expect(page.getByText(players[1]).first()).toBeVisible();

    const ended = await endedOf(admin, gameId);

    expect(ended?.status).toBe("ended");
    expect(ended?.tie_break?.shared).toBe(false);
  });
});

test("separates the leaders on a line of the sheet without asking", async ({
  page,
}) => {
  // Darwin's rule: the most points on one line of the sheet — which the table
  // fills in anyway, so asking for those points again would be a chore.
  const scoring = sheetScoring(
    [
      { key: "points", label: "Points" },
      { key: "theories", label: "Théories" },
    ],
    [
      {
        key: "theories",
        label: "Le plus de PV en Théories",
        source: "category",
        category: "theories",
        direction: "highest",
      },
    ],
  );

  await withParty(
    page,
    "Tie line",
    scoring,
    async ({ admin, players, gameId }) => {
      // Level on 15 in the lead, the second one ahead in Théories.
      await openScoreSheet(page, "Compter les points");
      await fillLine(page, "Points", players, [12, 8, 4]);
      await fillLine(page, "Théories", players, [3, 7, 9]);
      await page.getByRole("button", { name: "Total final" }).click();

      await page.getByRole("button", { name: "Afficher" }).click();
      await page.getByRole("button", { name: "Suivant" }).click();
      await page.getByRole("button", { name: "Départager" }).click();

      // Nothing to enter: the prompt goes straight to the outcome, the line's
      // points as its reason — the trailing player's are none of its business.
      const prompt = page.getByRole("dialog");

      await expect(prompt.getByRole("spinbutton")).toHaveCount(0);
      await expect(
        prompt.getByText(`— ${players[0]} 3, ${players[1]} 7`),
      ).toBeVisible();
      await prompt.getByRole("button", { name: "Terminer" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const ended = await endedOf(admin, gameId);

      expect(ended?.status).toBe("ended");
      expect(ended?.tie_break?.steps?.[0]?.values).toEqual({
        [ended?.tie_break?.tied?.[0] as string]: 3,
        [ended?.tie_break?.tied?.[1] as string]: 7,
      });
      expect(await seatsOf(admin, gameId)).toEqual([
        [15, false],
        [15, true],
        [13, false],
      ]);

      // The first player's two lines had been swapped: still 15, but 12 in
      // Théories now. Corrected, the rule crowns again from the sheet — the
      // old crown no longer holds.
      await page.goto(`/games/${gameId}/play`);
      await page.getByRole("button", { name: "Voir le score final" }).click();
      await page.getByRole("button", { name: "Corriger les scores" }).click();

      const form = page.getByTestId("score-correction");

      await fillLine(form, "Points", players, [3, 8, 4]);
      await fillLine(form, "Théories", players, [12, 7, 9]);
      await form
        .getByRole("button", { name: "Enregistrer la correction" })
        .click();
      await expect(form).toHaveCount(0);

      await expect
        .poll(async () => (await seatsOf(admin, gameId)).map(([, won]) => won))
        .toEqual([true, false, false]);

      const corrected = await endedOf(admin, gameId);

      expect(
        Object.values(corrected?.tie_break?.steps?.[0]?.values ?? {}).sort(),
      ).toEqual([12, 7].sort());
    },
  );
});

test("settles a tie over the score form when the table typed the totals", async ({
  page,
}) => {
  // Totals typed in at the end: the table counted, so it already knows.
  const scoring = {
    timing: "final",
    entry: "total",
    winCondition: { type: "highest" },
    tieBreak: [JETONS],
  };

  await withParty(
    page,
    "Typed",
    scoring,
    async ({ admin, players, gameId }) => {
      await openScoreSheet(page, "Entrer les scores");
      await page.getByLabel(`Score de ${players[0]}`).fill("10");
      await page.getByLabel(`Score de ${players[1]}`).fill("10");
      await page.getByLabel(`Score de ${players[2]}`).fill("4");

      // Level leaders are left uncrowned — the form proposes a lone leader only.
      await expect(page.getByText("🏆")).toHaveCount(0);
      await page.getByRole("button", { name: "Terminer", exact: true }).click();

      // No reveal to open the prompt from: it opens over the form, and nothing is
      // recorded until the leaders are separated.
      await expect(page.getByText("Classement final")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toBeVisible();

      // Stopped, waiting for its points: not in the books yet.
      expect((await endedOf(admin, gameId))?.status).toBe("scoring");

      await enterJetons(page, players);

      // The party goes straight into the books, exactly as a lone leader would
      // have — still no reveal.
      await expect(page.getByText("Partie terminée")).toBeVisible();
      await expect(page.getByText("Classement final")).toHaveCount(0);

      const ended = await endedOf(admin, gameId);

      expect(ended?.status).toBe("ended");
      expect(ended?.tie_break?.shared).toBe(false);
      expect(await seatsOf(admin, gameId)).toEqual([
        [10, false],
        [10, true],
        [4, false],
      ]);
    },
  );
});
