"use client";

import { useState } from "react";

import { FilterToggle } from "@/components/FilterToggle";
import type { Boardgame } from "@/lib/domain";
import {
  activeBoardgameFilterCount,
  type BoardgameEntry,
  type BoardgameFilter,
  type BoardgameSort,
  filterBoardgames,
  NO_BOARDGAME_FILTER,
  sortBoardgames,
} from "@/lib/game/boardgame-filters";
import { BoardgameFilterPanel } from "./BoardgameFilterPanel";

/** Brings a panel just opened on screen, wherever the list was scrolled. */
function reveal(panel: HTMLDivElement | null) {
  panel?.scrollIntoView({ block: "nearest" });
}

/**
 * Drives the games shelf's filters and order, the way `useGameFilter` drives the
 * parties': `filterToggle` in the heading and `filterPanel` under it, with the
 * games they leave in `shown`.
 *
 * The panel goes at the top of what scrolls, not in the heading: with four rows
 * of choices it is taller than a phone leaves beside the list. It therefore says
 * itself how many games are left, the list being below the fold while it is
 * open — and `unknownDuration` is then 0, for the note is not to be said twice.
 *
 * `sortable` is false while the group's history is not there to read: the shelf
 * then stays by name, and no other order is offered.
 */
export function useBoardgameFilter({
  boardgames,
  entries,
  query,
  sortable,
}: {
  /** Every game the filter chooses from, unfiltered. */
  boardgames: Boardgame[];
  /** The same games, each with its history. */
  entries: BoardgameEntry[];
  /** What is typed in the search field. */
  query: string;
  sortable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<BoardgameFilter>(NO_BOARDGAME_FILTER);
  const [sort, setSort] = useState<BoardgameSort>("name");

  const order: BoardgameSort = sortable ? sort : "name";
  const { shown, unknownDuration } = filterBoardgames(entries, filter, query);
  // The deactivated games are folded away while an active one is found, and
  // open on their own otherwise: the count is of the cards on screen.
  const activeCount = shown.filter(e => e.boardgame.isActive).length;

  const filterToggle = (
    <FilterToggle
      label="Filtrer les jeux"
      open={open}
      count={activeBoardgameFilterCount(filter)}
      onToggle={() => setOpen(!open)}
    />
  );

  const filterPanel = open ? (
    // `shrink-0`: a child of the scrolling column would otherwise be squeezed.
    <div ref={reveal} className="shrink-0">
      <BoardgameFilterPanel
        boardgames={boardgames}
        filter={filter}
        onChange={setFilter}
        sort={sort}
        onSort={sortable ? setSort : undefined}
        shownCount={activeCount || shown.length}
        unknownDuration={unknownDuration}
      />
    </div>
  ) : null;

  return {
    shown: sortBoardgames(shown, order),
    sort: order,
    unknownDuration: open ? 0 : unknownDuration,
    filterToggle,
    filterPanel,
    clearFilter: () => setFilter(NO_BOARDGAME_FILTER),
  };
}
