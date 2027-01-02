"use client";

import { useState } from "react";

/**
 * True from the first render `condition` is, and for good: a form is ready once
 * its lists have been read, and stays so when a later refresh fails.
 */
export function useLatch(condition: boolean): boolean {
  const [held, setHeld] = useState(false);

  if (condition && !held) {
    setHeld(true);
  }

  return held || condition;
}
