"use client";

import { type Dispatch, type SetStateAction, useMemo, useState } from "react";
import { StatTile } from "@/components/StatTile";
import type { BoardgameId, GameStatsRecord, PlayerId } from "@/lib/domain";
import { computeGlobalStats, type PlayersScope } from "@/lib/game/global-stats";
import { useBoardgames } from "@/lib/hooks/use-boardgames";
import { PlayerDetail } from "./PlayerDetail";
import { PlayerRankingTable } from "./PlayerRankingTable";
import { StatsFilterFields } from "./StatsFilters";
import { useStatsFilters } from "./use-stats-filters";

/**
 * "Joueurs" tab: a ranking of every player's individual stats, over whatever
 * two filters leave in scope.
 *
 * The games filter subtracts — every boardgame counts until one is unticked.
 * The presence filter narrows — pick one or more players and only the games
 * where all of them played are counted (the whole ranking still shows; it just
 * reflects that subset of games). Tapping a player opens their detail.
 */
export function PlayersTab({
  records,
  teamRecords,
  presentIds,
  setPresentIds,
  droppedIds,
  setDroppedIds,
}: Readonly<{
  records: GameStatsRecord[];
  /**
   * The parties played in teams: only their games are read here, so that one
   * played only in teams can be unticked out of the « En équipe » section.
   */
  teamRecords: readonly GameStatsRecord[];
  /**
   * The presence filter, held by the page: the « En équipe » section under
   * the tab narrows to the same players.
   */
  presentIds: string[];
  setPresentIds: Dispatch<SetStateAction<string[]>>;
  /**
   * The games unticked in « Jeux pris en compte », held by the page too: they
   * leave the « En équipe » section as well.
   */
  droppedIds: BoardgameId[];
  setDroppedIds: Dispatch<SetStateAction<BoardgameId[]>>;
}>) {
  const [detailId, setDetailId] = useState<PlayerId | null>(null);
  const { boardgames } = useBoardgames();
  const state = { presentIds, setPresentIds, droppedIds, setDroppedIds };
  const filters = useStatsFilters(records, teamRecords, state);
  // Everything downstream reads this rather than `records`: the ranking, the
  // players the presence filter offers, and the detail behind a player.
  const scoped = filters.scope.kept;

  const stats = useMemo(
    () => computeGlobalStats(scoped, { playerIds: presentIds as PlayerId[] }),
    [scoped, presentIds],
  );

  const detail = detailId
    ? (stats.players.find(p => p.playerId === detailId) ?? null)
    : null;

  if (detail) {
    return (
      <PlayerDetail
        player={detail}
        records={scoped}
        boardgames={boardgames}
        onBack={() => setDetailId(null)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Only the game count is meaningful globally; time/turn/score means mix
          boardgames, so they live in the per-game (Jeux) tab. */}
      <div className="w-40">
        <StatTile
          label="Parties terminées"
          value={String(stats.gameCount)}
          accent
        />
      </div>

      <StatsFilterFields filters={filters} state={state} />

      <RankingBody
        scope={filters.scope.state}
        players={stats.players}
        onSelect={setDetailId}
      />
    </div>
  );
}

/**
 * The ranking, or why there is none. Nothing ticked is a stop on the way to
 * « seulement celui-ci », not a dead end; and games still ticked that were
 * only ever played in teams have no classic party to rank. Either way, say so
 * plainly rather than show an empty ranking, which would read as « ces joueurs
 * n'ont jamais rien gagné ».
 */
function RankingBody({
  scope,
  players,
  onSelect,
}: Readonly<{
  scope: PlayersScope["state"];
  players: ReturnType<typeof computeGlobalStats>["players"];
  onSelect: (id: PlayerId) => void;
}>) {
  if (scope === "nothingTicked") {
    return (
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        Aucun jeu sélectionné. Coche ceux à prendre en compte, ou remets-les
        tous d&apos;un coup avec le «&nbsp;+&nbsp;».
      </p>
    );
  }

  if (scope === "noClassic") {
    return (
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        Aucune partie classique dans les jeux cochés : le classement est vide.
        Leurs parties par équipes sont plus bas, dans «&nbsp;En équipe&nbsp;».
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
        Classement des joueurs
      </h2>
      <PlayerRankingTable players={players} onSelect={onSelect} />
    </div>
  );
}
