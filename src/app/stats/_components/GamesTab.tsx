"use client";

import { DateWindow } from "@/components/DateWindow";
import { MultiSelectField } from "@/components/MultiSelectField";
import { OptionPicker } from "@/components/OptionPicker";
import type { GameStatsRecord } from "@/lib/domain";
import { GameSections } from "./GameSections";
import { useGamesTab } from "./use-games-tab";

/**
 * "Jeux" tab: pick a game, then see its aggregated stats over the selected
 * parties. The set of parties can be narrowed by present players and by an end
 * date window. Which figures show adapts to the game (e.g. score only when the
 * game keeps one). Dice distribution for dice games is coming with dice
 * tracking.
 */
export function GamesTab({
  records,
}: Readonly<{ records: GameStatsRecord[] }>) {
  const tab = useGamesTab(records);

  return (
    <div className="flex flex-col gap-6">
      <OptionPicker
        variant="chips"
        options={tab.games}
        value={tab.active}
        onChange={tab.setSelected}
      />

      <div className="flex flex-col gap-4 rounded-xl border border-black/10 p-4 dark:border-white/10">
        <MultiSelectField
          label="Avec les joueurs"
          options={tab.presenceOptions}
          selected={tab.presentIds}
          onChange={tab.setPresentIds}
        />
        <DateWindow
          from={tab.from}
          until={tab.until}
          onFrom={tab.setFrom}
          onUntil={tab.setUntil}
        />
      </div>

      {tab.gameCount === 0 ? (
        <p className="text-sm text-zinc-500">
          Aucune partie ne correspond à ces filtres.
        </p>
      ) : (
        <GameSections {...tab.sections} />
      )}
    </div>
  );
}
