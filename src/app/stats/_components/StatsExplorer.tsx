"use client";

import { type ReactNode, useState } from "react";

import { LoadError } from "@/components/LoadError";
import { TabButton, tabBarClass } from "@/components/TabButton";
import type { BoardgameId, GameStatsRecord, PlayerId } from "@/lib/domain";
import { statsContent } from "@/lib/game/team-stats";
import { useGameStats } from "@/lib/hooks/use-game-stats";
import { GamesTab } from "./GamesTab";
import { PlayersTab } from "./PlayersTab";
import { StatsFilterFields } from "./StatsFilters";
import { TeamStatsSection } from "./TeamStatsSection";
import { type StatsFilterState, useStatsFilters } from "./use-stats-filters";

type Tab = "joueurs" | "jeux";

/**
 * The statistics view: two tabs — "Joueurs" (default, per-player averages
 * across all games) and "Jeux" (pick a game, see its own averages). Both read
 * the same finished-game records and average them with `computeGlobalStats`.
 *
 * The parties played in teams stay out of both and have their « En équipe »
 * section under whichever tab is open — on its own while they are all there
 * is, under the same two filters then, with no tab around them. It follows
 * the Joueurs tab's two filters — the games left out of
 * « Jeux pris en compte » and the players of the presence filter — which is
 * why the page holds them; leaving the tab clears them, as it always has.
 */
export function StatsExplorer() {
  const { records, teamRecords, loading, error, reload } = useGameStats();
  const [tab, setTab] = useState<Tab>("joueurs");
  const [presentIds, setPresentIds] = useState<string[]>([]);
  const [droppedIds, setDroppedIds] = useState<BoardgameId[]>([]);

  if (loading) {
    return <p className="text-sm text-zinc-500">Chargement…</p>;
  }

  const content = statsContent(records.length, teamRecords.length);

  // Figures already read stay on screen when reading them again failed.
  if (error !== null && content === "empty") {
    return <LoadError message={error} onRetry={reload} />;
  }

  if (content === "empty") {
    return (
      <p className="text-sm text-zinc-500">
        Aucune partie terminée pour l&apos;instant. Les statistiques
        s&apos;afficheront une fois des parties jouées.
      </p>
    );
  }

  const teams =
    teamRecords.length === 0 ? null : (
      <TeamStatsSection
        teamRecords={teamRecords}
        picked={presentIds as PlayerId[]}
        dropped={droppedIds}
      />
    );

  // Only parties in teams so far: they make no individual stat, so no tab —
  // but the section still narrows by the games and the players, as it does
  // under the Joueurs tab.
  if (content === "teamsOnly") {
    return (
      <TeamsOnlyStats
        teamRecords={teamRecords}
        state={{
          presentIds,
          setPresentIds,
          droppedIds,
          setDroppedIds,
        }}
      >
        {teams}
      </TeamsOnlyStats>
    );
  }

  function open(next: Tab) {
    setTab(next);
    setPresentIds([]);
    setDroppedIds([]);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className={tabBarClass}>
        <TabButton active={tab === "joueurs"} onClick={() => open("joueurs")}>
          Joueurs
        </TabButton>
        <TabButton active={tab === "jeux"} onClick={() => open("jeux")}>
          Jeux
        </TabButton>
      </div>

      {tab === "joueurs" ? (
        <PlayersTab
          records={records}
          teamRecords={teamRecords}
          presentIds={presentIds}
          setPresentIds={setPresentIds}
          droppedIds={droppedIds}
          setDroppedIds={setDroppedIds}
        />
      ) : (
        <GamesTab records={records} />
      )}

      {teams}
    </div>
  );
}

/**
 * A page of parties in teams only: « Jeux pris en compte » and « Avec les
 * joueurs » over the « En équipe » section, which they narrow.
 */
function TeamsOnlyStats({
  teamRecords,
  state,
  children,
}: Readonly<{
  teamRecords: readonly GameStatsRecord[];
  state: StatsFilterState;
  children: ReactNode;
}>) {
  const filters = useStatsFilters(NO_RECORDS, teamRecords, state);

  return (
    <div className="flex flex-col gap-6">
      <StatsFilterFields filters={filters} state={state} />
      {children}
    </div>
  );
}

const NO_RECORDS: readonly GameStatsRecord[] = [];
