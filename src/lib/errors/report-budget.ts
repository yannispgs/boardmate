/** How many reports one account may have logged in a window. */
const MAX_REPORTS = 30;

/** The length of a window, in milliseconds. */
const WINDOW_MS = 60_000;

/**
 * Counts the reports of each account, so that a looping page (or a script)
 * cannot drown the logs. Kept in memory: each server instance counts on its
 * own, which is enough to bound the noise without a database write.
 *
 * @returns whether this account may still log a report
 */
export function createReportBudget(
  clock: () => number = Date.now,
): (userId: string) => boolean {
  const counts = new Map<string, number>();
  let windowStart = clock();

  return userId => {
    if (clock() - windowStart >= WINDOW_MS) {
      counts.clear();
      windowStart = clock();
    }

    const count = (counts.get(userId) ?? 0) + 1;
    counts.set(userId, count);

    return count <= MAX_REPORTS;
  };
}
