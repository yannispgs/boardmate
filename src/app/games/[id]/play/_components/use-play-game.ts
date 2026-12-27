"use client";

import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { GameId, PopulatedGame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { returnRead } from "@/lib/game/return-read";
import { useRefreshOnReturn } from "@/lib/hooks/use-refresh-on-return";
import { getGameRepository } from "@/lib/repositories";
import { createWriteGate } from "@/lib/ui/write-gate";

const LOAD_FAILED = "Impossible de charger la partie.";

/** The game being played, and the two ways the screen writes to it. */
export interface PlayGame {
  game: PopulatedGame | null;
  loading: boolean;
  error: string | null;
  /** A write is in flight: the controls that could double it are disabled. */
  busy: boolean;
  setError: Dispatch<SetStateAction<string | null>>;
  /** Reads the game again. Returns whether it could be read. */
  reload: () => Promise<boolean>;
  /**
   * Runs one change the table is waiting on: refuses to start a second while
   * one is in flight, holds the screen busy until it lands, and turns any
   * failure into `failure` on screen. Returns whether it went through.
   */
  run: (failure: string, mutate: () => Promise<void>) => Promise<boolean>;
  /**
   * Same, for a change the screen has already applied locally (a score typed
   * in, a die tapped): it persists in the background without freezing anything,
   * and only surfaces the failure. Returns whether it went through.
   */
  report: (failure: string, mutate: () => Promise<void>) => Promise<boolean>;
}

/**
 * Loads the played game and owns everything the whole screen writes through.
 *
 * When the network returns the party is read again, never written again: an end
 * of turn replayed on its own could count twice. That read waits for whatever
 * the screen has in flight, and only ever hands over a new `game` — the clock,
 * what is being typed and what was tapped live elsewhere, seeded once.
 */
export function usePlayGame(gameId: GameId): PlayGame {
  const repo = getGameRepository();
  const [game, setGame] = useState<PopulatedGame | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The latch {@link run} actually reads. `busy` is only what the screen is
  // painted from: `setBusy` lands on the next render, so a second write started
  // before that render would find it false and go through.
  const running = useRef(false);

  // Everything the screen asks for goes through it, reloads included, so that
  // the read on return never lands on top.
  const [gate] = useState(createWriteGate);
  const shown = useRef({ gameId, game, error });
  // The last failure of a background change, to tell its message from the others.
  const unsaved = useRef<string | null>(null);

  useEffect(() => {
    shown.current = { gameId, game, error };
  });

  const reload = useCallback(
    () =>
      gate.write(async () => {
        try {
          setGame(await repo.getPopulated(gameId));
          setError(null);

          return true;
        } catch (cause) {
          reportError(cause, "play-load");
          setError(LOAD_FAILED);

          return false;
        } finally {
          setLoading(false);
        }
      }),
    [repo, gameId, gate],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  useRefreshOnReturn(async () => {
    try {
      const read = await gate.read(() => repo.getPopulated(gameId));
      const now = shown.current;

      // The screen went on to the next party meanwhile.
      if (now.gameId !== gameId) {
        return;
      }

      const { apply, clearError } = returnRead(
        {
          game: now.game,
          loadFailed: now.error === LOAD_FAILED,
          unsaved: now.error !== null && now.error === unsaved.current,
        },
        read,
      );

      if (apply) {
        setGame(read);
      }

      if (clearError) {
        setError(null);
      }
    } catch (cause) {
      reportError(cause, "play-return-read");
      // What is on screen stays, and so does what it already says.
    }
  });

  async function attempt(
    failure: string,
    mutate: () => Promise<void>,
    background: boolean,
  ) {
    try {
      await gate.write(mutate);

      return true;
    } catch (cause) {
      reportError(cause, "play-write");
      unsaved.current = background ? failure : null;
      setError(failure);

      return false;
    }
  }

  const report = (failure: string, mutate: () => Promise<void>) =>
    attempt(failure, mutate, true);

  async function run(failure: string, mutate: () => Promise<void>) {
    if (running.current) {
      return false;
    }

    running.current = true;
    setBusy(true);

    try {
      return await attempt(failure, mutate, false);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { game, loading, error, busy, setError, reload, run, report };
}
