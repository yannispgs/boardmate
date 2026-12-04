"use client";

import type { PopulatedGame } from "@/lib/domain";
import type { UseTurnTimer } from "@/lib/hooks/use-turn-timer";
import { getGameRepository } from "@/lib/repositories";
import { AlreadyEndedError } from "@/lib/repositories/errors";
import type { ClosingTurn } from "@/lib/repositories/types";
import type { PlayGame } from "./use-play-game";

/**
 * Stopping a party before its points are counted, and taking it back.
 *
 * Both are table-wide: every phone has the screen open, and the second one to
 * press finds the party already moved. That is no failure — the reload shows
 * where the table is, with the reason under it.
 */
export function useStop(
  game: PopulatedGame,
  play: PlayGame,
  timer: UseTurnTimer,
  closingTurn: () => ClosingTurn | null,
) {
  const repo = getGameRepository();

  async function moved(cause: unknown) {
    if (!(cause instanceof AlreadyEndedError)) {
      throw cause;
    }

    // After the reload, which clears the message on its way in.
    await play.reload();
    play.setError(cause.message);
  }

  return {
    stop: () =>
      play.run("Impossible de terminer la partie.", async () => {
        try {
          await repo.stop(game.id, closingTurn());
          await play.reload();
        } catch (cause) {
          await moved(cause);
        }
      }),

    resume: () =>
      play.run("Impossible de reprendre la partie.", async () => {
        try {
          const resumedS = await repo.resume(game.id);

          timer.reset();
          if (resumedS !== null) {
            timer.setElapsed(resumedS);
          }
          await play.reload();
        } catch (cause) {
          await moved(cause);
        }
      }),
  };
}
