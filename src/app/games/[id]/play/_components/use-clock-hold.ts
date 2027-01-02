"use client";

import { useEffect } from "react";

/**
 * Holds the clock for as long as `open`, and lets go of it however that ends —
 * the prompt validated, cancelled, or taken off the screen with its parent.
 *
 * Writing down what a manche paid is nobody's turn: left running, the clock
 * charged the whole count to the player who happened to close the manche, as
 * overtime (owner, 2027-01-02).
 */
export function useClockHold(
  open: boolean,
  onHold: (hold: boolean) => void,
): void {
  useEffect(() => {
    if (!open) {
      return;
    }

    onHold(true);

    return () => onHold(false);
  }, [open, onHold]);
}
