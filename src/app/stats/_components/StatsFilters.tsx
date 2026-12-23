"use client";

import { MultiSelectField } from "@/components/MultiSelectField";
import type { StatsFilterState, StatsFilters } from "./use-stats-filters";

/**
 * The games filter, which subtracts — every boardgame counts until one is
 * unticked — and the presence filter, which narrows to the games where all
 * the players picked were present. The presence filter steps aside while no
 * game is ticked at all.
 */
export function StatsFilterFields({
  filters,
  state,
}: Readonly<{ filters: StatsFilters; state: StatsFilterState }>) {
  const nothingTicked = filters.scope.state === "nothingTicked";

  return (
    <>
      <div className="flex flex-col gap-1">
        <MultiSelectField
          label="Jeux pris en compte"
          options={filters.games}
          selected={state.droppedIds}
          onChange={filters.dropGames}
          excluding
        />
        {/* Silenced once nothing is ticked: « tous les jeux comptent » would
            then be the opposite of what the box says right above it. */}
        {nothingTicked ? null : (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Tous les jeux comptent ; décoche ceux à laisser de côté.
          </p>
        )}
      </div>

      {nothingTicked ? null : (
        <div className="flex flex-col gap-1">
          <MultiSelectField
            label="Avec les joueurs"
            options={filters.options}
            selected={state.presentIds}
            onChange={state.setPresentIds}
          />
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Ne garde que les parties où ces joueurs étaient présents.
          </p>
        </div>
      )}
    </>
  );
}
