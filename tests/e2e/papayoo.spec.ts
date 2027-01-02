import { openScoreSheet } from "./utils/end-of-game";
import { confirmLaunch } from "./utils/funnel";
import { adminClient, seedPlayers } from "./utils/supabase";
import { expect, test } from "./utils/test";

/**
 * A trick-taking game played one deal at a time (Papayoo, full-suite only —
 * untagged). Nothing is timed, so the play screen has neither countdown nor
 * turn to advance: it opens straight on the button that writes the score. The
 * twenty payoos plus the papayoo card put exactly 250 points on the table, so
 * the form refuses a sheet adding up to anything else — and the stats read the
 * two things that matter here: the heaviest totals, filed under the number of
 * players, and who gets away with nothing.
 */
test("scores a Papayoo party to 250 with no clock and no turns", async ({
  page,
}) => {
  const admin = adminClient();
  const players = await seedPlayers(3);
  let gameId: string | null = null;

  try {
    await page.goto("/games/new");
    await page.getByRole("button", { name: "Papayoo", exact: true }).click();
    await page
      .getByRole("button", { name: "Sans configuration", exact: true })
      .click();
    // Nothing hands the turn round here, so the launch has no order to build:
    // the step title drops « dans l'ordre de jeu »…
    await expect(
      page.getByRole("heading", {
        name: "3 · Choisis les joueurs",
        exact: true,
      }),
    ).toBeVisible();
    for (const name of players) {
      await page.getByRole("button", { name, exact: true }).click();
    }

    // …a picked player wears a checkmark instead of a seat number…
    await expect(page.getByText("✓").first()).toBeVisible();

    await page.getByRole("button", { name: "Continuer →" }).click();

    // …and the recap names no first player, since the launch would seat one and
    // never move off him.
    await expect(page.getByText("Premier joueur")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Tirer au sort/ }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmLaunch(page);

    // Nothing to time and nothing to advance: no play block, and no « Tour 1 »
    // sitting there for the whole party.
    await expect(
      page.getByRole("button", { name: "Entrer les scores" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Tour suivant →" }),
    ).toHaveCount(0);
    await expect(page.getByText("Tour 1", { exact: true })).toHaveCount(0);

    // No turn is ever recorded here, so the seating would have stayed
    // correctable all evening — for an order nothing on any screen reads.
    await expect(page.getByText("Corriger l'ordre des joueurs")).toHaveCount(0);

    await openScoreSheet(page, "Entrer les scores");
    await page.getByLabel(`Score de ${players[0]}`).fill("100");
    await page.getByLabel(`Score de ${players[1]}`).fill("100");

    // The last box is a subtraction nobody counts: the form has done it.
    await expect(page.getByLabel(`Score de ${players[2]}`)).toHaveValue("50");

    await page.getByLabel(`Score de ${players[2]}`).fill("100");

    // The complaint doubles as the running count: 300 payoos were never dealt.
    await expect(
      page.getByText("Le total doit faire 250 points (actuellement 300)."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Terminer", exact: true }),
    ).toBeDisabled();

    // Balanced: one player took nothing, which no rule of this game forbids.
    await page.getByLabel(`Score de ${players[2]}`).fill("0");
    await page.getByLabel(`Score de ${players[1]}`).fill("150");

    await expect(
      page.getByText("Le total doit faire 250 points", { exact: false }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Terminer", exact: true }).click();

    // The table added the piles up itself, so it already knows who won: the
    // standings are written straight into the books, with no reveal to sit
    // through.
    await expect(page.getByText("Partie terminée")).toBeVisible();
    await expect(page.getByText("Classement final")).toHaveCount(0);

    // The smallest pile of payoos takes it.
    const { data: recorded } = await admin
      .from("game_players")
      .select("score, is_winner")
      .eq("game_id", gameId as string)
      .order("seat_order");

    expect((recorded ?? []).map(r => [r.score, r.is_winner])).toEqual([
      [100, false],
      [150, false],
      [0, true],
    ]);

    // The party counted neither turn nor manche: rather than a wall of zeros,
    // « La partie » holds its scores alone. These players had never played the
    // game, so the players' section has nothing to place tonight among.
    await expect(
      page.getByRole("heading", { name: "La partie", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("party-scores")).toContainText("Étendue");
    // The mean is the 250 points shared out between three, every time.
    await expect(page.getByTestId("party-scores")).not.toContainText(
      "Score moyen",
    );
    await expect(page.getByText("Aucun tour n'a été chronométré")).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("button", { name: "Les joueurs", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText("Voir les statistiques ↓")).toBeVisible();

    // « Jeux » tab: the two figures a shared pile of points is worth reading.
    await page.goto("/stats");
    await page.getByRole("button", { name: "Jeux", exact: true }).click();
    await page.getByRole("button", { name: "Papayoo", exact: true }).click();

    await expect(page.getByText("Pires scores")).toBeVisible();
    await expect(page.getByText("À 3 joueurs")).toBeVisible();
    await expect(page.getByText("Qui finit le plus souvent à 0")).toBeVisible();
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: players[2] })
        .filter({ hasText: "partie à 0 sur" }),
    ).toContainText("1 partie à 0 sur 1 jouée");

    // The same hall of shame follows the player onto his own sheet.
    await page.getByRole("button", { name: "Joueurs", exact: true }).click();
    await page.getByRole("button", { name: players[1] }).first().click();

    await expect(page.getByText("Pires scores — Papayoo")).toBeVisible();
    await expect(
      page.getByText("0 partie à 0 sur 1 jouée — 0 %"),
    ).toBeVisible();
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", players);
  }
});
