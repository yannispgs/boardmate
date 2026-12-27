"use client";

import { useCallback, useEffect, useRef } from "react";

import { useRefreshOnReturn } from "./use-refresh-on-return";

/**
 * Runs `load` when the screen opens, when `load` itself changes, and when the
 * network returns; what it returns runs it once more.
 *
 * Only the last run counts: `live()` turns false for the ones before it, and
 * for all of them once the screen is left. `load` asks it before it shows
 * anything, and deals with its own failure.
 *
 * @param load stable (`useCallback`), or it runs again on every render
 */
export function useReload(
  load: (live: () => boolean) => Promise<void>,
): () => Promise<void> {
  const last = useRef(0);

  const run = useCallback(() => {
    last.current += 1;

    const mine = last.current;

    return load(() => mine === last.current);
  }, [load]);

  useEffect(() => {
    void run();

    return () => {
      last.current += 1;
    };
  }, [run]);

  useRefreshOnReturn(run);

  return run;
}
