import type { ShownTurn } from "@/lib/repositories/types";

/*
 * What becomes of the clock when a press that ends a turn or a phase fails.
 *
 * The clock restarts on the press, before the answer. A failed press gives its
 * time back, but a failure does not say whether the press was recorded: only
 * the answer may have been lost. That stays in doubt until the game is seen
 * again — still there, the time was rightly given back; moved on, it is already
 * in the books and comes off the clock.
 */

/** What a clock held when it was cleared. */
export interface ClockReading {
  activeMs: number;
  pausedMs: number;
  pauses: number;
}

/** Where the game stood, whoever was up. */
type Position = Pick<ShownTurn, "turn" | "stage" | "phase">;

/** A press that failed, and may have been recorded all the same. */
export interface PressDoubt {
  at: Position;
  /** Null when it is known to be recorded, only the screen being behind. */
  cleared: ClockReading | null;
}

/** `reading` turned into what takes it off a clock, never into more time. */
export function takenOff(reading: ClockReading): ClockReading {
  return {
    activeMs: -Math.max(0, reading.activeMs),
    pausedMs: -reading.pausedMs,
    pauses: -reading.pauses,
  };
}

/** `reading` changed by `by`, never below nothing. */
export function adjusted(
  reading: ClockReading,
  by: ClockReading,
): ClockReading {
  return {
    activeMs: Math.max(0, reading.activeMs + by.activeMs),
    pausedMs: Math.max(0, reading.pausedMs + by.pausedMs),
    pauses: Math.max(0, reading.pauses + by.pauses),
  };
}

/**
 * What a refused press gives back. The game had moved: with an earlier press in
 * doubt, that one was recorded, and the time since belongs to the turn now on.
 * Without one, another phone moved it, and this clock starts from the press.
 */
export function givenBackOnRefusal(
  cleared: ClockReading,
  doubt: PressDoubt | null,
): ClockReading | null {
  if (doubt === null) {
    return null;
  }

  return doubt.cleared === null
    ? cleared
    : adjusted(cleared, takenOff(doubt.cleared));
}

/**
 * The doubt once the clock was set by hand, `byMs` further on. The table puts
 * right the turn it sees, which is the one the failed press ended. Kept below
 * nothing if it goes there, so that a second correction can undo the first.
 */
export function correctedDoubt(
  doubt: PressDoubt | null,
  byMs: number,
): PressDoubt | null {
  if (!doubt?.cleared) {
    return doubt;
  }

  return {
    ...doubt,
    cleared: { ...doubt.cleared, activeMs: doubt.cleared.activeMs + byMs },
  };
}

/** Whether the game has left the place where the press in doubt was made. */
export function movedSince(doubt: PressDoubt, now: Position): boolean {
  return (
    doubt.at.turn !== now.turn ||
    doubt.at.stage !== now.stage ||
    doubt.at.phase !== now.phase
  );
}
