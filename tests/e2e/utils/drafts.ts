import { expect, type Page } from "@playwright/test";

/** What a form filled back from the phone shows. */
export const resumedNotice = (page: Page) =>
  page.getByText("Saisie reprise", { exact: true });

/** The drafts the phone currently holds, whatever account or form. */
export const draftKeys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(window.localStorage).filter(key =>
      key.startsWith("boardmate.draft."),
    ),
  );

/** « Effacer » on the notice, then in the dialog asking to confirm it. */
export async function eraseResumed(page: Page) {
  await page.getByRole("button", { name: "Effacer", exact: true }).click();

  const dialog = page.getByRole("dialog").filter({
    hasText: "Effacer la saisie reprise ?",
  });

  await dialog.getByRole("button", { name: "Effacer", exact: true }).click();

  await expect(dialog).toHaveCount(0);
}
