/**
 * Keeps track of the latest of a series of async tasks (a logo upload, a link
 * check…), so the result of one overtaken by a newer task or cancelled outright
 * is dropped instead of overwriting what the user chose since.
 *
 * Pure: no React, unit-tested.
 */

/** The latest-task tracker, as {@link createLatestTask} hands it out. */
export interface LatestTask {
  /** Starts a task; the check it returns tells whether it is still the latest. */
  start(): () => boolean;
  /** Makes every task started so far outdated (a cancel, a new choice). */
  cancel(): void;
}

/** A fresh tracker, with no task started yet. */
export function createLatestTask(): LatestTask {
  let latest = 0;

  return {
    start() {
      latest += 1;
      const task = latest;

      return () => task === latest;
    },
    cancel() {
      latest += 1;
    },
  };
}
