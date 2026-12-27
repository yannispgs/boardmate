"use client";

import { useEffect, useRef } from "react";
import type { PopulatedGame } from "@/lib/domain";
import {
  type ClockReading,
  givenBackOnRefusal,
  movedSince,
  type PressDoubt,
  takenOff,
} from "@/lib/game/press-clock";
import type { UseTurnTimer } from "@/lib/hooks/use-turn-timer";
import { TurnMovedError } from "@/lib/repositories/errors";
import type { PlayGame } from "./use-play-game";

export interface PressClock {
  /**
   * A press that ends the turn or the phase: restarts the clock at once, writes,
   * and settles the clock on how it went. A game that had moved is read again
   * and the table told; `failure` is what any other failure says.
   */
  press: (failure: string, write: () => Promise<void>) => Promise<void>;
  /** The clock was just set to what the database knows: nothing is in doubt. */
  forget: () => void;
}

/** The clock of the presses that end a turn or a phase (see `press-clock`). */
export function usePressClock(
  game: PopulatedGame,
  play: PlayGame,
  timer: UseTurnTimer,
): PressClock {
  const doubt = useRef<PressDoubt | null>(null);
  const { turn, stage, phase } = game;
  const { adjust } = timer;

  // The game read again elsewhere than where a press failed: that press had
  // been recorded, or another phone's was. Either way its time is in the books.
  useEffect(() => {
    if (
      doubt.current !== null &&
      movedSince(doubt.current, { turn, stage, phase })
    ) {
      adjust(takenOff(doubt.current.cleared));
      doubt.current = null;
    }
  }, [turn, stage, phase, adjust]);

  function refused(cleared: ClockReading, earlier: PressDoubt | null) {
    const back = givenBackOnRefusal(cleared, earlier);

    if (back !== null) {
      adjust(back);
    }
  }

  async function press(failure: string, write: () => Promise<void>) {
    const cleared = timer.reset();
    const earlier = doubt.current;

    doubt.current = null;

    const went = await play.run(failure, async () => {
      try {
        await write();
      } catch (cause) {
        // The game is no longer where this phone shows it — another phone
        // played, or the answer to a first press was lost: nothing was
        // recorded, and the reload shows the turn on. Said out loud, or the
        // screen moving on would pass for the press having counted.
        if (!(cause instanceof TurnMovedError)) {
          throw cause;
        }

        refused(cleared, earlier);

        // After the reload, which clears the message on its way in; a reload
        // that failed has its own.
        if (await play.reload()) {
          play.setError(cause.message);
        }

        return;
      }

      await play.reload();
    });

    if (!went) {
      adjust(cleared);
      doubt.current = earlier ?? { at: { turn, stage, phase }, cleared };
    }
  }

  return {
    press,
    forget: () => {
      doubt.current = null;
    },
  };
}
