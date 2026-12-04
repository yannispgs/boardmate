import { expect, type Locator, type Page, test } from "@playwright/test";

import { funnelToPlay } from "./utils/funnel";
import { clockSeconds } from "./utils/play-screen";
import { adminClient, CATAN_MIN_PLAYERS, seedPlayers } from "./utils/supabase";

/** Holds a button down until it fires — a tap does nothing on it. */
async function hold(page: Page, button: Locator, until: Locator) {
  const box = await button.boundingBox();

  if (box === null) {
    throw new Error("the button has no box");
  }

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(until).toBeVisible();
  await page.mouse.up();
}

/**
 * « Terminer la partie », then the points (full-suite only — untagged): the
 * party stops on the turn in progress, waits for its points as « Scores à
 * saisir », can be taken back, and is only in the books once scored.
 */
test("stops the party, hands it back, then scores it", async ({ page }) => {
  const admin = adminClient();
  const players = await seedPlayers(CATAN_MIN_PLAYERS);
  let gameId: string | null = null;

  try {
    gameId = await funnelToPlay(page, players);
    await page.getByRole("button", { name: "Tour suivant →" }).click();

    // Catan may stop on any turn: the table is asked, by the name of who is up.
    await page
      .getByRole("button", { name: "Terminer la partie", exact: true })
      .click();

    const dialog = page.getByRole("dialog");

    await expect(dialog).toContainText(`Le tour de ${players[1]}`);
    await dialog.getByRole("button", { name: "Terminer", exact: true }).click();

    // Stopped: nothing is played any more, the points are still to count.
    await expect(
      page.getByText("Scores à saisir", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Tour suivant →" }),
    ).toHaveCount(0);

    const { data: stopped } = await admin
      .from("games")
      .select("status, ended_at")
      .eq("id", gameId)
      .single();

    expect(stopped?.status).toBe("scoring");
    expect(stopped?.ended_at).not.toBeNull();

    // Stopped too early: held, then confirmed by the player whose turn comes
    // back.
    await admin
      .from("game_turns")
      .update({ duration_s: 20 })
      .eq("game_id", gameId)
      .eq("turn_no", 2);
    await page.reload();

    const resume = page.getByRole("button", { name: "Reprendre la partie" });

    await resume.click();
    await expect(dialog).toHaveCount(0);
    await hold(page, resume, dialog);
    await expect(dialog).toContainText(`${players[1]} reprend son tour à 0:20`);
    await dialog
      .getByRole("button", { name: "Reprendre", exact: true })
      .click();

    await expect(
      page.getByRole("button", { name: "Tour suivant →" }),
    ).toBeVisible();
    // The clock picks up where the turn stood.
    expect(await clockSeconds(page)).toBeLessThanOrEqual(25);

    // Stopped again, and scored this time: only now is it over.
    await page
      .getByRole("button", { name: "Terminer la partie", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Terminer", exact: true }).click();
    await page.getByRole("button", { name: "Désigner le gagnant" }).click();
    await page.getByRole("button", { name: players[0], exact: true }).click();
    await page.getByRole("button", { name: "Terminer", exact: true }).click();

    await expect(page.getByText("Partie terminée")).toBeVisible();

    const { data: ended } = await admin
      .from("games")
      .select("status")
      .eq("id", gameId)
      .single();
    const { count } = await admin
      .from("game_turns")
      .select("id", { count: "exact", head: true })
      .eq("game_id", gameId);

    expect(ended?.status).toBe("ended");
    // The turn played, and the one it stopped on — once.
    expect(count).toBe(2);
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", players);
  }
});

/**
 * Two phones at the table (full-suite only — untagged): the one that did not
 * tap follows the stop, then the resume, without a reload — it never offers
 * « Tour suivant » on a party that is no longer played.
 */
test("follows a stop and a resume made on another phone", async ({
  page,
  browser,
}) => {
  const admin = adminClient();
  const players = await seedPlayers(CATAN_MIN_PLAYERS);
  const other = await (
    await browser.newContext({ storageState: "tests/e2e/.auth/user.json" })
  ).newPage();
  let gameId: string | null = null;

  try {
    gameId = await funnelToPlay(page, players);
    await other.goto(`/games/${gameId}/play`);

    const otherNext = other.getByRole("button", { name: "Tour suivant →" });

    await expect(otherNext).toBeVisible();

    await page
      .getByRole("button", { name: "Terminer la partie", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Terminer", exact: true })
      .click();

    await expect(
      other.getByText("Scores à saisir", { exact: true }),
    ).toBeVisible();
    await expect(otherNext).toHaveCount(0);

    const resume = page.getByRole("button", { name: "Reprendre la partie" });
    const dialog = page.getByRole("dialog");

    await hold(page, resume, dialog);
    await dialog
      .getByRole("button", { name: "Reprendre", exact: true })
      .click();

    await expect(otherNext).toBeVisible();
  } finally {
    await other.context().close();
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }
    await admin.from("players").delete().in("name", players);
  }
});
