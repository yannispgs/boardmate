import type { Page } from "@playwright/test";

/**
 * Lets the writes to `path` (under `/rest/v1/`) reach the database, but not
 * their answer reach the phone — until the function returned is called.
 */
export async function loseAnswers(
  page: Page,
  path: string,
): Promise<() => Promise<void>> {
  const calls = `**/rest/v1/${path}`;

  await page.route(calls, async route => {
    await route.fetch();
    await route.abort();
  });

  return () => page.unroute(calls);
}
