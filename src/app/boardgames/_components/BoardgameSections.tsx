"use client";

import { outlineTextButtonClass } from "@/components/ui";
import type { Boardgame } from "@/lib/domain";
import type {
  BoardgameEntry,
  BoardgameSort,
} from "@/lib/game/boardgame-filters";
import { unknownDurationNote } from "@/lib/game/boardgame-labels";
import { BoardgameCardList } from "./BoardgameCardList";

/**
 * The shelf in its two parts, the games in use and the deactivated ones, as the
 * filters leave them — with a way back when they leave nothing.
 */
export function BoardgameSections({
  entries,
  sort,
  unknownDuration,
  onClear,
  onDeactivate,
  onReactivate,
}: Readonly<{
  /** The games to show, already filtered and ordered. */
  entries: BoardgameEntry[];
  sort: BoardgameSort;
  /** Games a duration filter hides because their length is unknown. */
  unknownDuration: number;
  /** Clears the search and the filters. */
  onClear: () => void;
  onDeactivate?: (b: Boardgame) => void;
  onReactivate?: (b: Boardgame) => void;
}>) {
  const note = unknownDurationNote(unknownDuration);
  const active = entries.filter(e => e.boardgame.isActive);

  return (
    <>
      {note === null ? null : (
        <p className="-mb-3 text-xs text-zinc-500">{note}</p>
      )}

      {entries.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-zinc-500">Aucun jeu ne correspond.</p>
          <button
            type="button"
            onClick={onClear}
            className={outlineTextButtonClass}
          >
            Effacer les filtres
          </button>
        </div>
      ) : null}

      <BoardgameCardList
        title="Jeux actifs"
        entries={active}
        sort={sort}
        onToggle={onDeactivate}
        actionLabel="Désactiver"
      />
      <BoardgameCardList
        title="Désactivés"
        entries={entries.filter(e => !e.boardgame.isActive)}
        sort={sort}
        onToggle={onReactivate}
        actionLabel="Réactiver"
        dimmed
        collapsible
        // The only games found: folded, they would read as nothing found.
        unfolded={active.length === 0}
      />
    </>
  );
}
