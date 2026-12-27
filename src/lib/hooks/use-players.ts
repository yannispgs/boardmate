"use client";

import { useCallback, useEffect, useState } from "react";

import type { NewPlayer, Player, PlayerId } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getPlayerRepository } from "@/lib/repositories";
import { useRefreshOnReturn } from "./use-refresh-on-return";

interface UsePlayers {
  players: Player[];
  loading: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
  addPlayer: (input: NewPlayer) => Promise<void>;
  setActive: (id: PlayerId, isActive: boolean) => Promise<void>;
  rename: (id: PlayerId, name: string) => Promise<void>;
  removePlayer: (id: PlayerId) => Promise<void>;
}

/**
 * Loads players and keeps them in sync. Refetches after local mutations and on
 * any remote change (Realtime), so lists stay current across devices.
 */
export function usePlayers(): UsePlayers {
  const repo = getPlayerRepository();
  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setPlayers(await repo.list());
      setError(null);
    } catch (cause) {
      reportError(cause, "players-load");
      setError("Impossible de charger les joueurs.");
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

  const addPlayer = useCallback(
    async (input: NewPlayer) => {
      await repo.create(input);
      await refresh();
    },
    [repo, refresh],
  );

  const setActive = useCallback(
    async (id: PlayerId, isActive: boolean) => {
      await repo.setActive(id, isActive);
      await refresh();
    },
    [repo, refresh],
  );

  const rename = useCallback(
    async (id: PlayerId, name: string) => {
      await repo.update(id, { name });
      await refresh();
    },
    [repo, refresh],
  );

  const removePlayer = useCallback(
    async (id: PlayerId) => {
      await repo.remove(id);
      await refresh();
    },
    [repo, refresh],
  );

  return {
    players,
    loading,
    error,
    reload: refresh,
    addPlayer,
    setActive,
    rename,
    removePlayer,
  };
}
