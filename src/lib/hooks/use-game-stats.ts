"use client";

import { useCallback, useEffect, useState } from "react";

import type { GameStatsRecord } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { splitByMode } from "@/lib/game/team-mode";
import { getGameRepository } from "@/lib/repositories";
import { useRefreshOnReturn } from "./use-refresh-on-return";

interface UseGameStats {
  /** The classic parties: the only ones an individual stat may read. */
  records: GameStatsRecord[];
  /** The parties played in teams, for the team section alone. */
  teamRecords: GameStatsRecord[];
  loading: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
}

/**
 * Loads every finished game reduced for cross-game aggregation (the global
 * stats page) and keeps it in sync with Realtime game changes.
 *
 * Split by mode on the way in: a party played in teams enters no individual
 * stat (wins, scores, records, parties played, presence, turn times), so every
 * consumer reading `records` sees the classic parties only.
 */
export function useGameStats(): UseGameStats {
  const repo = getGameRepository();
  const [stats, setStats] = useState<{
    records: GameStatsRecord[];
    teamRecords: GameStatsRecord[];
  }>({ records: [], teamRecords: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { individual, teams } = splitByMode(await repo.listStats());
      setStats({ records: individual, teamRecords: teams });
      setError(null);
    } catch (cause) {
      reportError(cause, "game-stats");
      setError("Impossible de charger les statistiques.");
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

  return { ...stats, loading, error, reload: refresh };
}
