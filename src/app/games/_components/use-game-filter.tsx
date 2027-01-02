"use client";

import { useState } from "react";

import { FilterToggle } from "@/components/FilterToggle";
import type { BoardgameId, GameListItem } from "@/lib/domain";
import {
  activeFilterCount,
  type GameFilter,
  NO_GAME_FILTER,
} from "@/lib/game/game-filters";
import { GameFilterPanel } from "./GameFilterPanel";

/**
 * Drives the games list's filter the way {@link useSearch} drives its search:
 * render `filterToggle` in the screen heading's action slot and `filterPanel`
 * right under the heading, then narrow the list with `filter`.
 *
 * Folding the panel away leaves the criteria in place — you fold it *because*
 * you are done choosing — so the funnel carries a count of what is still on.
 */
export function useGameFilter({
  games,
  nameOf,
}: {
  /** Every game the filter chooses from, unfiltered. */
  games: GameListItem[];
  nameOf: (id: BoardgameId) => string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<GameFilter>(NO_GAME_FILTER);

  const filterToggle = (
    <FilterToggle
      label="Filtrer les parties"
      open={open}
      count={activeFilterCount(filter)}
      onToggle={() => setOpen(!open)}
    />
  );

  const filterPanel = open ? (
    <GameFilterPanel
      games={games}
      nameOf={nameOf}
      filter={filter}
      onChange={setFilter}
    />
  ) : null;

  return { filter, filterToggle, filterPanel };
}
