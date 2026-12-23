"use client";

import { useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { TabButton, tabBarClass } from "@/components/TabButton";
import type { BoardgameId, PlayerId } from "@/lib/domain";
import { statsContent } from "@/lib/game/team-stats";
import { useGameStats } from "@/lib/hooks/use-game-stats";
import { GamesTab } from "./GamesTab";
import { PlayersTab } from "./PlayersTab";
import { TeamStatsSection } from "./TeamStatsSection";

type Tab = "joueurs" | "jeux";

/**
 * The statistics view: two tabs — "Joueurs" (default, per-player averages
 * across all games) and "Jeux" (pick a game, see its own averages). Both read
 * the same finished-game records and average them with `computeGlobalStats`.
 *
 * The parties played in teams stay out of both and have their « En équipe »
 * section under whichever tab is open — on its own while they are all there
 * is. It follows the Joueurs tab's two filters — the games left out of
 * « Jeux pris en compte » and the players of the presence filter — which is
 * why the page holds them; leaving the tab clears them, as it always has.
 */
export function StatsExplorer() {
  const { records, teamRecords, loading, error } = useGameStats();
  const [tab, setTab] = useState<Tab>("joueurs");
  const [presentIds, setPresentIds] = useState<string[]>([]);
  const [droppedIds, setDroppedIds] = useState<BoardgameId[]>([]);

  if (loading) {
    return <p className="text-sm text-zinc-500">Chargement…</p>;
  }

  if (error) {
    return <ErrorText message={error} />;
  }

  const content = statsContent(records.length, teamRecords.length);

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

  // Only parties in teams so far: they make no individual stat, so no tab.
  if (content === "teamsOnly") {
    return teams;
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
