"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GameId } from "@/lib/domain";
import { scoringTakeOverAt } from "@/lib/game/scoring-lock";
import { getGameRepository } from "@/lib/repositories";
import type { ScoringLock } from "@/lib/repositories/types";

export interface ScoringLockState {
  /** Who holds the score form: nobody, this phone, or another one. */
  holder: ScoringLock["holder"];
  /**
   * This phone has asked for the form and is waiting for the answer: the
   * sheet is already open under the player's thumb.
   */
  asking: boolean;
  /** Another phone holds the form, and has for long enough to be relieved. */
  canTakeOver: boolean;
  /** Asks for the form; resolves to whether this phone now holds it. */
  claim: (options?: { takeOver?: boolean }) => Promise<boolean>;
  /** Gives the form back, if this phone holds it. */
  release: () => Promise<void>;
}

const NOBODY: ScoringLock = { holder: null, lockedAt: null };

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
  // Read by the leave handlers, which must not re-subscribe on every change,
  // and by a release waiting on a claim — before the screen has re-rendered.
  const held = useRef(false);
  // The claim on its way, if one is.
  const pending = useRef<Promise<ScoringLock> | null>(null);
  const [asking, setAsking] = useState(false);

  const show = useCallback((next: ScoringLock) => {
    held.current = next.holder === "me";
    setLock(next);
  }, []);

  useEffect(() => repo.watchScoringLock(gameId, show), [repo, gameId, show]);

  useEffect(() => {
    const leave = () => {
      if (held.current) {
        repo.releaseScoringOnExit(gameId);
      }
    };

    window.addEventListener("pagehide", leave);

    return () => {
      window.removeEventListener("pagehide", leave);

      const claim = pending.current;

      if (held.current) {
        void repo.releaseScoring(gameId);
      } else if (claim !== null) {
        void claim
          .then(got =>
            got.holder === "me" ? repo.releaseScoring(gameId) : null,
          )
          .catch(() => null);
      }
    };
  }, [repo, gameId]);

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

  const claim = useCallback(
    async (options?: { takeOver?: boolean }) => {
      const asked = repo.claimScoring(gameId, options);

      pending.current = asked;
      setAsking(true);

      try {
        const claimed = await asked;

        show(claimed);

        return claimed.holder === "me";
      } finally {
        if (pending.current === asked) {
          pending.current = null;
          setAsking(false);
        }
      }
    },
    [repo, gameId, show],
  );

  const release = useCallback(async () => {
    // A claim still on its way is waited for: the form it brings back is
    // this phone's to give back.
    await pending.current?.catch(() => null);

    if (!held.current) {
      return;
    }

    await repo.releaseScoring(gameId);
    show(NOBODY);
  }, [repo, gameId, show]);

  return {
    holder: lock.holder,
    asking,
    canTakeOver: takeOverAt !== null && takeOverAt <= now,
    claim,
    release,
  };
}
