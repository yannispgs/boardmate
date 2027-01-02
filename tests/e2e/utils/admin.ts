import { expect, type Page } from "@playwright/test";

/**
 * Shows a tab of the administration screen. Clicked again until it is raised:
 * the bar is drawn before the page has hydrated, and a click that early is
 * lost without a word.
 */
export async function showAdminTab(
  page: Page,
  name: "Rôles" | "Comptes",
): Promise<void> {
  const tab = page.getByRole("button", { name, exact: true });

  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveClass(/shadow-sm/, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}
