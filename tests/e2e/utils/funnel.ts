import { expect, type Page } from "@playwright/test";

import { CATAN_NAME } from "./supabase";

/**
 * Walks the new-game funnel as far as the recap — jeu → config → joueurs — and
 * stops there, where a scenario can tweak what the table is about to play.
 * Pass a `configName` to pick a seeded config, or omit it to play « Sans
 * configuration ». The game is Catan unless `gameName` says otherwise.
 */
export async function funnelToRecap(
  page: Page,
  players: string[],
  configName?: string,
  gameName: string = CATAN_NAME,
): Promise<void> {
  await page.goto("/games/new");
  await page.getByRole("button", { name: gameName, exact: true }).click();

  await page
    .getByRole("button", {
      name: configName ?? "Sans configuration",
      exact: true,
    })
    .click();

  for (const name of players) {
    await page.getByRole("button", { name, exact: true }).click();
  }
  await page.getByRole("button", { name: "Continuer →" }).click();
}

/**
 * Walks the new-game funnel end to end — jeu → config → joueurs → récap →
 * plateau → final confirmation — and lands on the freshly created game's play
 * screen. Pass a `configName` to pick a seeded config, or omit it to play
 * "Sans configuration". Returns the new game's id (parsed from the URL).
 */
export async function funnelToPlay(
  page: Page,
  players: string[],
  configName?: string,
): Promise<string> {
  await funnelToRecap(page, players, configName);

  // Recap step, then the board step Catan games get, then the final dialog.
  await page.getByRole("button", { name: "Choisis le plateau →" }).click();
  await page.getByRole("button", { name: "Valider ce plateau" }).click();

  return confirmLaunch(page);
}

/**
 * Starts the game on the play screen: every game opens on its preparation, the
 * clock held until « Lancer la partie » is tapped.
 */
export async function launchPlay(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Lancer la partie →" }).click();
  await expect(
    page.getByRole("button", { name: "Lancer la partie →" }),
  ).toBeHidden();
}

/**
 * Confirms the final « Créer » dialog and waits for the play screen, which
 * opens on the game's preparation. Returns the new game's id (from the URL).
 */
export async function confirmCreate(page: Page): Promise<string> {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Créer", exact: true })
    .click();

  await expect(page).toHaveURL(/\/games\/[0-9a-f-]+\/play$/);

  return page.url().match(/games\/([0-9a-f-]+)\/play/)?.[1] ?? "";
}

/**
 * Confirms the final « Créer » dialog and launches the game on the play
 * screen. Returns the new game's id (parsed from the URL).
 */
export async function confirmLaunch(page: Page): Promise<string> {
  const id = await confirmCreate(page);

  await launchPlay(page);

  return id;
}
