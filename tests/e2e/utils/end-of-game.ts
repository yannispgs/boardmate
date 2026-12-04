import { expect, type Page } from "@playwright/test";

/**
 * Closes the score sheet the reveal hands a sheet-scored game over to, and
 * checks it lands on the finished party's own screen — the one every game ends
 * on, whatever it is scored with.
 */
export async function leaveScoreSheet(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Continuer", exact: true }).click();

  await expect(page.getByText("Partie terminée !")).toBeVisible();
}

/** Leaves the finished party's screen for the games list. */
export async function backToGames(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Retour aux parties" }).click();

  await expect(page).toHaveURL(/\/games$/);
}

/**
 * « Terminer la partie »: the party stops and waits for its points. Answers
 * the confirmation a game that may stop mid-lap asks for (Catan).
 */
export async function stopGame(page: Page): Promise<void> {
  const confirm = page.getByRole("button", { name: "Terminer", exact: true });
  const stopped = page.getByText("Scores à saisir", { exact: true });

  await page
    .getByRole("button", { name: "Terminer la partie", exact: true })
    .click();
  await expect(confirm.or(stopped)).toBeVisible();

  if (await confirm.isVisible()) {
    await confirm.click();
  }

  await expect(stopped).toBeVisible();
}

/**
 * Opens the end-of-game sheet. A timed party is stopped first — the sheet is
 * only offered once it is — while a game that times nothing (Papayoo) offers
 * the sheet straight away.
 */
export async function openScoreSheet(
  page: Page,
  name: "Compter les points" | "Entrer les scores",
): Promise<void> {
  const sheet = page.getByRole("button", { name, exact: true });
  const stop = page.getByRole("button", {
    name: "Terminer la partie",
    exact: true,
  });

  await expect(stop.or(sheet)).toBeVisible();

  if (await stop.isVisible()) {
    await stopGame(page);
  }

  await sheet.click();
}
