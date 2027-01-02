"use client";

import { ChevronRightIcon } from "@/components/icons";
import { sectionHeadingClass } from "@/components/ui";
import type { Boardgame } from "@/lib/domain";
import type {
  BoardgameEntry,
  BoardgameSort,
} from "@/lib/game/boardgame-filters";
import { BoardgameCard } from "./BoardgameCard";

/**
 * A titled list of boardgames. Renders a `BoardgameCard` per item; the
 * deactivated section passes `collapsible` to hide its cards behind a
 * disclosure (collapsed by default). `onToggle` is optional and travels down
 * as it comes: without it the account may not hide or restore a game.
 */
export function BoardgameCardList({
  title,
  entries,
  sort,
  onToggle,
  actionLabel,
  dimmed = false,
  collapsible = false,
  unfolded = false,
}: Readonly<{
  title: string;
  entries: BoardgameEntry[];
  sort: BoardgameSort;
  onToggle?: (b: Boardgame) => void;
  actionLabel: string;
  dimmed?: boolean;
  collapsible?: boolean;
  /** Whether a collapsible list starts open. */
  unfolded?: boolean;
}>) {
  if (entries.length === 0) {
    return null;
  }

  const cards = (
    <ul className="flex flex-col gap-2">
      {entries.map(entry => (
        <BoardgameCard
          key={entry.boardgame.id}
          entry={entry}
          sort={sort}
          onToggle={onToggle}
          actionLabel={actionLabel}
          dimmed={dimmed}
        />
      ))}
    </ul>
  );

  if (collapsible) {
    return (
      <details open={unfolded} className="group flex flex-col">
        <summary
          className={`sticky top-0 z-10 flex cursor-pointer list-none items-center gap-1.5 bg-[var(--background)] pt-1 pb-2 ${sectionHeadingClass}`}
        >
          <ChevronRightIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
          {title} · {entries.length}
        </summary>
        {cards}
      </details>
    );
  }

  return (
    <section className="flex flex-col">
      <h2
        className={`sticky top-0 z-10 bg-[var(--background)] pt-1 pb-2 ${sectionHeadingClass}`}
      >
        {title} · {entries.length}
      </h2>
      {cards}
    </section>
  );
}
