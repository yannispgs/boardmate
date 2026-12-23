"use client";

import { useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { TabButton, tabBarClass } from "@/components/TabButton";
import type { PlayerId } from "@/lib/domain";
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
 * is. It narrows to the players of the Joueurs tab's presence filter, which is
 * why the page holds that filter; leaving the tab clears it, as it always has.
 */
export function StatsExplorer() {
  const { records, teamRecords, loading, error } = useGameStats();
  const [tab, setTab] = useState<Tab>("joueurs");
  const [presentIds, setPresentIds] = useState<string[]>([]);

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
      />
    );

  // Only parties in teams so far: they make no individual stat, so no tab.
  if (content === "teamsOnly") {
    return teams;
  }

  function open(next: Tab) {
    setTab(next);
    setPresentIds([]);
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
          presentIds={presentIds}
          setPresentIds={setPresentIds}
        />
      ) : (
        <GamesTab records={records} />
      )}

      {teams}
    </div>
  );
}
