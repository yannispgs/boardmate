"use client";

import { type Dispatch, type SetStateAction, useMemo } from "react";

import type { BoardgameId, GameStatsRecord } from "@/lib/domain";
import {
  boardgameOptions,
  coPlayerOptions,
  type PlayersScope,
  playersScope,
} from "@/lib/game/global-stats";

/** The two filters of the stats page, as the page holds them. */
export interface StatsFilterState {
  presentIds: string[];
  setPresentIds: Dispatch<SetStateAction<string[]>>;
  droppedIds: BoardgameId[];
  setDroppedIds: Dispatch<SetStateAction<BoardgameId[]>>;
}

export interface StatsFilters {
  /** Every game played, classic or in teams: « Jeux pris en compte ». */
  games: Array<{ id: BoardgameId; name: string }>;
  scope: PlayersScope;
  /** The players « Avec les joueurs » offers. */
  options: Array<{ id: string; name: string }>;
  /** Unticks `ids`, pruning the players nobody played those games with. */
  dropGames: (ids: BoardgameId[]) => void;
}

/**
 * « Jeux pris en compte » and « Avec les joueurs », worked out once for the
 * Joueurs tab and for a page of parties in teams only, which has no tab but
 * still narrows its « En équipe » section by the same two filters.
 */
export function useStatsFilters(
  records: readonly GameStatsRecord[],
  teamRecords: readonly GameStatsRecord[],
  { presentIds, setPresentIds, droppedIds, setDroppedIds }: StatsFilterState,
): StatsFilters {
  // A game played only in teams is on offer too: unticking it changes nothing
  // in the ranking (it has no classic party) but takes it out of « En équipe ».
  const games = useMemo(
    () => boardgameOptions(records, teamRecords),
    [records, teamRecords],
  );
  const scope = useMemo(
    () => playersScope(records, teamRecords, games, droppedIds),
    [records, teamRecords, games, droppedIds],
  );
  // Narrowed to players who share a game with everyone already picked, so the
  // presence filter never selects an empty set of games.
  const options = useMemo(
    () => coPlayerOptions(scope.presenceBase, presentIds),
    [scope, presentIds],
  );

  function dropGames(ids: BoardgameId[]) {
    const left = coPlayerOptions(
      playersScope(records, teamRecords, games, ids).presenceBase,
      [],
    );

    setDroppedIds(ids);

    // Unticking every game is a deliberate state — the way to « seulement
    // celui-ci » without unticking nine others — and the presence filter is
    // simply out of sight while it lasts, so there is nothing to prune yet.
    if (left.length === 0) {
      return;
    }

    // Somebody nobody played those games with would otherwise sit on in the
    // presence filter as a bare id, with nothing left to count.
    setPresentIds(current =>
      current.filter(id => left.some(option => option.id === id)),
    );
  }

  return { games, scope, options, dropGames };
}
