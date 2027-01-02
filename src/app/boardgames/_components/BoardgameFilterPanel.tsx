"use client";

import { FilterPanel } from "@/components/FilterPanel";
import { OptionPicker, type PickerOption } from "@/components/OptionPicker";
import type { Boardgame } from "@/lib/domain";
import {
  activeBoardgameFilterCount,
  type BoardgameFilter,
  type BoardgameSort,
  type DurationRange,
  NO_BOARDGAME_FILTER,
  type PlayStyle,
  playerCountChoices,
} from "@/lib/game/boardgame-filters";
import { shownNote, unknownDurationNote } from "@/lib/game/boardgame-labels";

/** What a picker holds for a criterion that asks nothing. */
const ANY = "any";

const DURATIONS: PickerOption<DurationRange | typeof ANY>[] = [
  { value: ANY, label: "Toutes" },
  { value: "short", label: "< 30 min" },
  { value: "medium", label: "30–60 min" },
  { value: "long", label: "> 1 h" },
];

const STYLES: PickerOption<PlayStyle | typeof ANY>[] = [
  { value: ANY, label: "Tous" },
  { value: "solo", label: "Chacun pour soi" },
  { value: "teams", label: "En équipes" },
  { value: "coop", label: "Coopératif" },
];

const SORTS: PickerOption<BoardgameSort>[] = [
  { value: "name", label: "Nom" },
  { value: "mostPlayed", label: "Les plus joués" },
  { value: "recentlyPlayed", label: "Joués récemment" },
  { value: "longestUnplayed", label: "Pas joués depuis longtemps" },
];

/** What the games shelf is narrowed and ordered by. */
export function BoardgameFilterPanel({
  boardgames,
  filter,
  onChange,
  sort,
  onSort,
  shownCount,
  unknownDuration,
}: Readonly<{
  /** Every game the filter chooses from, unfiltered. */
  boardgames: Boardgame[];
  filter: BoardgameFilter;
  onChange: (filter: BoardgameFilter) => void;
  sort: BoardgameSort;
  /** Left out, no order is offered. */
  onSort?: (sort: BoardgameSort) => void;
  /** Games the search and the filters leave. */
  shownCount: number;
  /** Games a duration filter hides because their length is unknown. */
  unknownDuration: number;
}>) {
  // 0 stands for « Tous »: no table seats nobody.
  const counts = [
    { value: 0, label: "Tous" },
    ...playerCountChoices(boardgames).map(n => ({
      value: n,
      label: String(n),
    })),
  ];
  const active = activeBoardgameFilterCount(filter) > 0;
  const hidden = unknownDurationNote(unknownDuration);

  return (
    <FilterPanel
      onClear={active ? () => onChange(NO_BOARDGAME_FILTER) : undefined}
    >
      <OptionPicker
        variant="chips"
        label="Nombre de joueurs"
        options={counts}
        value={filter.playerCount ?? 0}
        onChange={n => onChange({ ...filter, playerCount: n || null })}
      />

      <OptionPicker
        variant="chips"
        label="Durée"
        options={DURATIONS}
        value={filter.duration ?? ANY}
        onChange={v => onChange({ ...filter, duration: v === ANY ? null : v })}
      />

      <OptionPicker
        variant="chips"
        label="Type"
        options={STYLES}
        value={filter.style ?? ANY}
        onChange={v => onChange({ ...filter, style: v === ANY ? null : v })}
      />

      {onSort === undefined ? null : (
        <OptionPicker
          variant="chips"
          label="Trier par"
          options={SORTS}
          value={sort}
          onChange={onSort}
        />
      )}

      {active ? (
        <div className="text-xs text-zinc-500">
          <p>{shownNote(shownCount)}</p>
          {hidden === null ? null : <p>{hidden}</p>}
        </div>
      ) : null}
    </FilterPanel>
  );
}
