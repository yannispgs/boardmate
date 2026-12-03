import { expect, test } from "@playwright/test";

import { confirmCreate, funnelToRecap } from "./utils/funnel";
import {
  adminClient,
  CATAN_MIN_PLAYERS,
  deleteFaqEntries,
  seedFaqEntries,
  seedPlayers,
} from "./utils/supabase";

const STEP = "E2E Plateau";
const QUESTION = "E2E Peut-on échanger au port ?";

/**
 * The preparation every game opens on (full-suite only — untagged): the clock
 * holds, « Mise en place » shows the steps written in the FAQ and nothing
 * else, and a tap on the clock launches the game as the button would.
 */
test("sets the game up, then launches it from the clock", async ({ page }) => {
  const admin = adminClient();
  const players = await seedPlayers(CATAN_MIN_PLAYERS);
  const written = await seedFaqEntries([
    {
      question: STEP,
      answer: "Les tuiles terrain au centre.",
      scope: "catan",
      kind: "setup",
    },
    { question: QUESTION, answer: "Oui, à 2 contre 1.", scope: "catan" },
  ]);
  let gameId = "";

  try {
    await funnelToRecap(page, players);
    await page.getByRole("button", { name: "Choisis le plateau →" }).click();
    await page.getByRole("button", { name: "Valider ce plateau" }).click();
    gameId = await confirmCreate(page);

    await expect(page.getByText("Préparation", { exact: true })).toBeVisible();
    // Nothing is played yet: no turn to end, no game to end.
    await expect(
      page.getByRole("button", { name: /Tour suivant/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Entrer les scores" }),
    ).toHaveCount(0);

    // The setup steps, and only them.
    await page.getByRole("button", { name: "Mise en place" }).click();

    const steps = page.getByRole("dialog", { name: "Mise en place" });

    await expect(steps.getByText(STEP)).toBeVisible();
    await expect(
      steps.getByText("Les tuiles terrain au centre."),
    ).toBeVisible();
    await expect(steps.getByText(QUESTION)).toHaveCount(0);
    await steps.getByRole("button", { name: "Fermer" }).click();

    // The clock holds while the table sets up.
    const clock = page.getByRole("button", {
      name: "Lancer la partie",
      exact: true,
    });
    const before = await clock.textContent();

    await page.waitForTimeout(1500);
    expect(await clock.textContent()).toBe(before);

    // A tap on it launches the game.
    await clock.click();

    await expect(
      page.getByRole("button", { name: "Lancer la partie →" }),
    ).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Mise en place" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Tour suivant/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Mettre en pause" }),
    ).toBeVisible();

    const { data: game } = await admin
      .from("games")
      .select("play_started_at")
      .eq("id", gameId)
      .single();

    expect(game?.play_started_at).not.toBeNull();
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await deleteFaqEntries(written);
    await admin.from("players").delete().in("name", players);
  }
});
