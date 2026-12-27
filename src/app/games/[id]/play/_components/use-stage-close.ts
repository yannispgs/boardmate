"use client";

import { useRef } from "react";
import type { PhaseSpec, PopulatedGame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { heldSeconds, shownTurn } from "@/lib/game/shown-turn";
import type { UseTurnTimer } from "@/lib/hooks/use-turn-timer";
import { getGameRepository } from "@/lib/repositories";
import { TurnMovedError } from "@/lib/repositories/errors";
import type { PlayGame } from "./use-play-game";

type Bank = Parameters<ReturnType<typeof getGameRepository>["endPhase"]>[1];

export interface StageClose {
  /** The manche was written down: banks its clock and starts it afresh. */
  bank: () => Promise<void>;
  /** Opens the manche after `closed`. Returns whether it is open. */
  openNext: (closed: number) => Promise<boolean>;
  /**
   * One last try at a bank that failed, before the game ends without it.
   * Returns whether to go on: false on a second press while one is in flight.
   */
  settle: () => Promise<boolean>;
}

/**
 * Closing a manche the table counts itself, and opening the next one.
 *
 * `phase` is the one whose clock the manche banks (Phase 10's stopwatch, the
 * tricks in Luz) — null in a game that times no manche (Odin).
 */
export function useStageClose(
  game: PopulatedGame,
  play: PlayGame,
  timer: UseTurnTimer,
  phase: PhaseSpec | null,
): StageClose {
  const repo = getGameRepository();
  // What the manche took, until the database has it: a bank that failed goes
  // again with the next press, before the manche it belongs to is left.
  const pending = useRef<Bank | null>(null);

  async function flush() {
    if (pending.current === null) {
      return;
    }

    try {
      await repo.endPhase(game.id, pending.current);
    } catch (cause) {
      // Already in the books: the answer was lost, or another phone closed the
      // manche too.
      if (!(cause instanceof TurnMovedError)) {
        throw cause;
      }
    }

    pending.current = null;
  }

  async function bank() {
    if (phase === null) {
      return;
    }

    const { turn, stage, phase: index } = shownTurn(game);

    // The clock starts afresh for the next manche — the deal included, which
    // is part of playing it.
    pending.current = {
      phaseKey: phase.key,
      durationS: timer.elapsedS,
      heldS: heldSeconds(game, phase.key),
      // The next manche opens on its first phase again (Luz: the bets).
      next: { index: 0, stageEnds: false },
      // Not who is first at the table: the seats can still be put right during
      // the manche, and its time would be refused for it.
      shown: { turn, stage, phase: index },
    };
    timer.reset();

    await play.run("Impossible d'enregistrer la durée de la manche.", flush);
  }

  // Opening the next manche is the whole of such a game's « turn »: nobody was
  // up, so there is no turn to record — only one more manche to deal.
  async function openNext(closed: number) {
    let read = false;

    const went = await play.run(
      "Impossible d'ouvrir la manche suivante.",
      async () => {
        await flush();

        try {
          await repo.advanceStage(game.id, closed);
        } catch (cause) {
          // Opened already, by another phone or by a press whose answer was
          // lost: the table is where it asked to be.
          if (!(cause instanceof TurnMovedError)) {
            throw cause;
          }
        }

        read = await play.reload();
      },
    );

    // Not read back, the screen still shows the manche that was just counted.
    return went && read;
  }

  function settle() {
    return play.run("Impossible d'enregistrer la durée de la manche.", () =>
      flush().catch(cause => reportError(cause, "stage-bank")),
    );
  }

  return { bank, openNext, settle };
}
