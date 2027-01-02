/**
 * What the home page says about the games: the ones still on the table, to be
 * picked back up, and the last few finished.
 *
 * Pure: no vendor types, no React, unit-tested. The date is formatted by the
 * caller, in the reader's browser (see the conventions on dates).
 */

import type { EndCampsSpec, GameListItem, StageSpec } from "@/lib/domain";

import { lostByAll } from "./end-camps";
import { gameProgress } from "./game-progress";
import { listedTeams } from "./team-mode";
import { formatNames } from "./tie-break";

/** What the home page needs to know about a boardgame. */
export interface HomeBoardgame {
  name: string;
  stages: StageSpec | null;
  /** Absent → not won by a camp. */
  endCamps?: EndCampsSpec | null;
}

export interface OngoingSummary {
  id: string;
  title: string;
  players: string;
  /** Stopped, its points still to count. */
  stopped: boolean;
}

export interface RecentSummary {
  id: string;
  name: string;
  detail: string;
}

const UNKNOWN = "Partie";

function newestFirst(a: string, b: string): number {
  return b.localeCompare(a);
}

/**
 * The games in progress, most recently started first: « Catan · Tour 7 » (or
 * « Catan · Scores à saisir » once stopped), and who is playing.
 */
export function ongoingSummaries(
  games: readonly GameListItem[],
  boardgameOf: (game: GameListItem) => HomeBoardgame | undefined,
): OngoingSummary[] {
  return [...games]
    .sort((a, b) => newestFirst(a.startedAt, b.startedAt))
    .map(game => {
      const boardgame = boardgameOf(game);
      const progress = gameProgress(game, boardgame?.stages ?? null);
      const stopped = game.status === "scoring";
      const where = stopped
        ? "Scores à saisir"
        : `${progress.label} ${progress.count}`;

      return {
        id: game.id,
        title: `${boardgame?.name ?? UNKNOWN} · ${where}`,
        players: game.players.map(p => p.name).join(", "),
        stopped,
      };
    });
}

/**
 * The last `limit` finished games, most recently ended first: the game, who
 * won it and when.
 */
export function recentSummaries(
  games: readonly GameListItem[],
  boardgameOf: (game: GameListItem) => HomeBoardgame | undefined,
  limit: number,
  formatDay: (iso: string) => string,
): RecentSummary[] {
  return [...games]
    .sort((a, b) =>
      newestFirst(a.endedAt ?? a.startedAt, b.endedAt ?? b.startedAt),
    )
    .slice(0, limit)
    .map(game => {
      // A team game is won by a team, named by its members: « Lulu + Yannou ».
      const winners =
        game.mode === "teams"
          ? listedTeams(game.players)
              .filter(t => t.won)
              .map(t => t.label)
          : game.players.filter(p => p.isWinner).map(p => p.name);
      const boardgame = boardgameOf(game);
      const outcome = lostByAll(boardgame?.endCamps, game.players)
        ? "Toute la table perd"
        : formatNames(winners);
      const day = formatDay(game.endedAt ?? game.startedAt);

      return {
        id: game.id,
        name: boardgame?.name ?? UNKNOWN,
        detail: outcome === "" ? day : `${outcome} · ${day}`,
      };
    });
}
