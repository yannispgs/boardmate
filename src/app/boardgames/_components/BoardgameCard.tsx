"use client";

import Link from "next/link";

import { EyeIcon, EyeOffIcon } from "@/components/icons";
import { iconButtonClass } from "@/components/ui";
import type { Boardgame } from "@/lib/domain";
import type {
  BoardgameEntry,
  BoardgameSort,
} from "@/lib/game/boardgame-filters";
import { boardgameMeta, sortFigure } from "@/lib/game/boardgame-labels";

/**
 * A single boardgame row: logo, name + meta, and the one action that belongs to
 * the list itself — hiding a game from the selections, or bringing it back.
 * Everything else about a game (its settings, extensions, records, FAQ) lives
 * on the game's own page, which the row opens: six side doors on one row left
 * no width for the name of the game they were about.
 *
 * Ordered by the parties played, the row adds the figure it is ranked on.
 *
 * An omitted `onToggle` draws no button: the account holds no permission for
 * that write, and offering it would only earn a refusal from the database.
 */
export function BoardgameCard({
  entry,
  sort,
  onToggle,
  actionLabel,
  dimmed = false,
}: Readonly<{
  entry: BoardgameEntry;
  sort: BoardgameSort;
  onToggle?: (b: Boardgame) => void;
  actionLabel: string;
  dimmed?: boolean;
}>) {
  const b = entry.boardgame;
  const figure = sortFigure(entry, sort);

  return (
    <li
      className={`flex items-center gap-2 rounded-xl border border-black/10 bg-white pr-3 dark:border-white/10 dark:bg-zinc-900 ${
        dimmed ? "opacity-60" : ""
      }`}
    >
      {/* The row is the link, minus the button beside it: a control nested in a
          link is a mis-tap waiting to happen on a phone. */}
      <Link
        href={`/boardgames/${b.id}/edit`}
        aria-label={b.name}
        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3"
      >
        {b.logoUrl ? (
          // biome-ignore lint/performance/noImgElement: arbitrary Storage URLs, no next/image loader configured yet
          <img
            src={b.logoUrl}
            alt=""
            className="h-10 w-10 shrink-0 rounded-lg object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-black/5 text-lg dark:bg-white/5"
          >
            🎲
          </span>
        )}
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{b.name}</span>
          <span className="truncate text-xs text-zinc-500">
            {boardgameMeta(entry)}
          </span>
          {figure === null ? null : (
            <span className="truncate text-xs text-indigo-600 dark:text-indigo-300">
              {figure}
            </span>
          )}
        </div>
      </Link>
      {onToggle === undefined ? null : (
        <button
          type="button"
          onClick={() => onToggle(b)}
          aria-label={`${actionLabel} ${b.name}`}
          title={actionLabel}
          className={iconButtonClass}
        >
          {dimmed ? <EyeIcon /> : <EyeOffIcon />}
        </button>
      )}
    </li>
  );
}
