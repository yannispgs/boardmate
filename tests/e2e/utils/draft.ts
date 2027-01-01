import { expect, type Page } from "@playwright/test";

/** What a form taken back after a reload shows, and what it keeps. */

export const resumedNotice = (page: Page) =>
  page.getByText("Saisie reprise", { exact: true });

/** The keys of the drafts the phone holds, whatever their form. */
export const draftKeys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(window.localStorage).filter(key =>
      key.startsWith("boardmate.draft."),
    ),
  );

/** « Effacer » on the notice, then in the dialog asking to confirm it. */
export async function eraseResumed(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Effacer", exact: true }).click();

  const dialog = page.getByRole("dialog").filter({
    hasText: "Effacer la saisie reprise ?",
  });

  await dialog.getByRole("button", { name: "Effacer", exact: true }).click();

  await expect(dialog).toHaveCount(0);
}
