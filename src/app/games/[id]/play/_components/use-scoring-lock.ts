"use client";

import { useEffect, useMemo, useState } from "react";
import type { GameId } from "@/lib/domain";
import { createScoringClaims, NOBODY } from "@/lib/game/scoring-claims";
import { scoringTakeOverAt } from "@/lib/game/scoring-lock";
import { getGameRepository } from "@/lib/repositories";
import type { ScoringLock } from "@/lib/repositories/types";

export interface ScoringLockState {
  /** Who holds the score form: nobody, this phone, or another one. */
  holder: ScoringLock["holder"];
  /**
   * This phone has opened the sheet and is waiting for the form: the sheet is
   * already under the player's thumb.
   */
  asking: boolean;
  /** Another phone holds the form, and has for long enough to be relieved. */
  canTakeOver: boolean;
  /** Asks for the form; resolves to whether this phone now holds it. */
  claim: (options?: { takeOver?: boolean }) => Promise<boolean>;
  /** Gives the form back, if this phone holds it or a claim brings it back. */
  release: () => Promise<void>;
}

/**
 * Who is counting the points of a party, followed live across the phones at
 * the table: a form opened on one phone greys the button out on the others as
 * it happens, not on their next reload.
 *
 * The phone holding the form gives it back however it leaves: unmounting the
 * screen (another page of the app) or the page going away altogether — and so
 * does a phone that leaves while its claim is still on its way: the form it is
 * given then goes straight back, instead of staying held by nobody at the
 * table for ten minutes.
 */
export function useScoringLock(gameId: GameId): ScoringLockState {
  const repo = getGameRepository();
  const [lock, setLock] = useState<ScoringLock>(NOBODY);
  const [now, setNow] = useState(() => Date.now());
  const [asking, setAsking] = useState(false);

  const claims = useMemo(
    () =>
      createScoringClaims(
        {
          claim: options => repo.claimScoring(gameId, options),
          release: () => repo.releaseScoring(gameId),
          releaseOnExit: () => repo.releaseScoringOnExit(gameId),
        },
        setLock,
        setAsking,
      ),
    [repo, gameId],
  );

  useEffect(
    () => repo.watchScoringLock(gameId, claims.show),
    [repo, gameId, claims],
  );

  useEffect(() => {
    window.addEventListener("pagehide", claims.leavePage);

    return () => {
      window.removeEventListener("pagehide", claims.leavePage);
      claims.leaveScreen();
    };
  }, [claims]);

  // The take-over is offered at a moment nothing else re-renders the screen
  // for: the clock is woken up then, once.
  const takeOverAt =
    lock.holder === "other" && lock.lockedAt !== null
      ? scoringTakeOverAt(lock.lockedAt).getTime()
      : null;

  useEffect(() => {
    if (takeOverAt === null || takeOverAt <= now) {
      return;
    }

    // `now` may be as old as the screen: the wait is measured from this moment.
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.max(0, takeOverAt - Date.now()),
    );

    return () => window.clearTimeout(timer);
  }, [takeOverAt, now]);

  return {
    holder: lock.holder,
    asking,
    canTakeOver: takeOverAt !== null && takeOverAt <= now,
    claim: claims.claim,
    release: claims.release,
  };
}
