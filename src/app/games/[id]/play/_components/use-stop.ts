"use client";

import { useEffect, useRef } from "react";
import type { PopulatedGame } from "@/lib/domain";
import { shownTurn } from "@/lib/game/shown-turn";
import type { UseTurnTimer } from "@/lib/hooks/use-turn-timer";
import { getGameRepository } from "@/lib/repositories";
import {
  AlreadyEndedError,
  ScoringLockedError,
  TurnMovedError,
} from "@/lib/repositories/errors";
import type { ClosingTurn } from "@/lib/repositories/types";
import type { PlayGame } from "./use-play-game";
import type { PressClock } from "./use-press-clock";

/**
 * Stopping a party before its points are counted, and taking it back.
 *
 * Both are table-wide: every phone has the screen open, and the second one to
 * press finds the party already moved. That is no failure — the reload shows
 * where the table is, with the reason under it.
 *
 * The other phones follow as it happens: a phone still showing « Tour
 * suivant » on a stopped party would otherwise offer a turn the database
 * refuses, and a stopped one would never learn the party was taken back.
 * The end is not followed: the phone that records it stays on its reveal
 * while the party is already `ended`, and a reload would cut it short.
 *
 * A change is weighed against the screen as it stands when it lands, not as
 * it stood when the watch began, and by the status stored then
 * (`watchStatus`), not the one the change carried: a turn played before the
 * stop, or this phone's own stop, may come back as late as the reveal.
 */
export function useStop(
  game: PopulatedGame,
  play: PlayGame,
  timer: UseTurnTimer,
  clock: PressClock,
  closingTurn: () => ClosingTurn | null,
) {
  const repo = getGameRepository();
  const shown = useRef({ status: game.status, reload: play.reload });

  useEffect(() => {
    shown.current = { status: game.status, reload: play.reload };
  });

  useEffect(
    () =>
      repo.watchStatus(game.id, status => {
        const { status: now, reload } = shown.current;

        if ((status === "ongoing" || status === "scoring") && status !== now) {
          void reload();
        }
      }),
    [repo, game.id],
  );

  async function moved(cause: unknown) {
    if (
      !(cause instanceof AlreadyEndedError) &&
      !(cause instanceof ScoringLockedError) &&
      !(cause instanceof TurnMovedError)
    ) {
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
          await repo.stop(game.id, closingTurn(), shownTurn(game));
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
          clock.forget();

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
