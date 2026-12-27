import { reportError } from "@/lib/errors/report-error";

/** What to say when an action fails: a fixed text, or one chosen from the error. */
export type ActionFailure = string | ((error: unknown) => string);

/**
 * What a screen does once an action was confirmed (or needs none):
 * clear the previous error, run the action, read the data again, and
 * show the action's own error if it threw. Shared by `useListSection` and the
 * incident screen.
 */
export async function runThenReload(
  action: () => Promise<void>,
  failure: ActionFailure,
  {
    load,
    setError,
  }: {
    load: () => Promise<void>;
    setError: (message: string | null) => void;
  },
): Promise<void> {
  setError(null);
  let failed: string | null = null;
  try {
    await action();
  } catch (error_) {
    reportError(error_, "list-action");
    failed = typeof failure === "string" ? failure : failure(error_);
  }
  await load();
  // Set after the reload: a reload failing too must not hide what the action
  // itself said.
  if (failed !== null) {
    setError(failed);
  }
}
