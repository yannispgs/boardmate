import { expect, type Page, test } from "@playwright/test";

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

/** The phone is on the launched game: a turn to end, no preparation left. */
async function expectLaunched(page: Page) {
  await expect(
    page.getByRole("button", { name: /Tour suivant/ }),
  ).toBeVisible();
  await expect(page.getByText("Préparation", { exact: true })).toHaveCount(0);
}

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
    await expect(
      page.getByRole("button", { name: "Terminer la partie", exact: true }),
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

    // The clock holds while the table sets up, and says what a tap does.
    const clock = page.getByRole("button", {
      name: "Lancer la partie",
      exact: true,
    });

    await expect(clock).toContainText("Toucher pour lancer", {
      ignoreCase: true,
    });
    await expect(clock).toContainText("45");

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

    // The screen moves on the tap, before the launch is written (it steps
    // back if the write fails): the date is awaited, not read once.
    const startedAt = async () => {
      const { data: game } = await admin
        .from("games")
        .select("play_started_at")
        .eq("id", gameId)
        .single();

      return game?.play_started_at ?? null;
    };

    await expect.poll(startedAt).not.toBeNull();

    // Written, and the screen stayed on the launched game.
    await expectLaunched(page);
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await deleteFaqEntries(written);
    await admin.from("players").delete().in("name", players);
  }
});

/**
 * Two phones at the table (full-suite only — untagged): the one that did not
 * tap follows the launch on its own, without a reload.
 */
test("follows a launch made on another phone", async ({ page, browser }) => {
  const admin = adminClient();
  const players = await seedPlayers(CATAN_MIN_PLAYERS);
  const other = await (
    await browser.newContext({ storageState: "tests/e2e/.auth/user.json" })
  ).newPage();
  let gameId = "";

  try {
    await funnelToRecap(page, players);
    await page.getByRole("button", { name: "Choisis le plateau →" }).click();
    await page.getByRole("button", { name: "Valider ce plateau" }).click();
    gameId = await confirmCreate(page);

    await other.goto(`/games/${gameId}/play`);
    await expect(other.getByText("Préparation", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Lancer la partie →" }).click();

    await expectLaunched(other);
  } finally {
    await other.context().close();
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", players);
  }
});
