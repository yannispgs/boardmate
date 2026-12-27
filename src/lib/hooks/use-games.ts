"use client";

import { useCallback, useEffect, useState } from "react";

import type {
  Game,
  GameId,
  GameListItem,
  NewFinishedGame,
  NewGame,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getGameRepository } from "@/lib/repositories";
import { useRefreshOnReturn } from "./use-refresh-on-return";

interface UseGames {
  /** Ongoing games (in progress). */
  games: GameListItem[];
  /** Ended games, for the "finished" disclosure. */
  endedGames: GameListItem[];
  loading: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
  createGame: (input: NewGame) => Promise<Game>;
  /** Records an already-finished game (counts in stats, no play history). */
  createFinished: (input: NewFinishedGame) => Promise<Game>;
  /** Abandons a game — permanently deletes it and its rows. */
  removeGame: (id: GameId) => Promise<void>;
}

/**
 * Loads ongoing and ended games and keeps them in sync (refetch on local
 * mutation and on Realtime change).
 */
export function useGames(): UseGames {
  const repo = getGameRepository();
  const [games, setGames] = useState<GameListItem[]>([]);
  const [endedGames, setEndedGames] = useState<GameListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [ongoing, ended] = await Promise.all([
        repo.list({ status: "ongoing" }),
        repo.list({ status: "ended" }),
      ]);
      setGames(ongoing);
      setEndedGames(ended);
      setError(null);
    } catch (cause) {
      reportError(cause, "games-load");
      setError("Impossible de charger les parties.");
    } finally {
      setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    refresh();
    const unsubscribe = repo.subscribe(() => {
      refresh();
    });
    return unsubscribe;
  }, [repo, refresh]);

  useRefreshOnReturn(refresh);

  const createGame = useCallback(
    async (input: NewGame) => {
      const game = await repo.create(input);
      await refresh();
      return game;
    },
    [repo, refresh],
  );

  const createFinished = useCallback(
    async (input: NewFinishedGame) => {
      const game = await repo.createFinished(input);
      await refresh();
      return game;
    },
    [repo, refresh],
  );

  const removeGame = useCallback(
    async (id: GameId) => {
      await repo.remove(id);
      await refresh();
    },
    [repo, refresh],
  );

  return {
    games,
    endedGames,
    loading,
    error,
    reload: refresh,
    createGame,
    createFinished,
    removeGame,
  };
}
