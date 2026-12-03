"use client";

import { ChevronRightIcon } from "@/components/icons";
import type { Player } from "@/lib/domain";
import { PlayerCard } from "./PlayerCard";

const headingClass =
  "text-xs font-semibold uppercase tracking-wide text-zinc-400";

/**
 * A titled list of players. Renders a `PlayerCard` per item; the deactivated
 * section passes `collapsible` to hide its cards behind a disclosure (collapsed
 * by default). Handlers are optional and travel down as they come: a missing
 * one means the account may not perform that write.
 */
export function PlayerCardList({
  title,
  players,
  onToggle,
  actionLabel,
  onDelete,
  onRename,
  dimmed = false,
  collapsible = false,
}: Readonly<{
  title: string;
  players: Player[];
  onToggle?: (player: Player) => void;
  actionLabel: string;
  onDelete?: (player: Player) => void;
  onRename?: (player: Player, name: string) => Promise<string | null>;
  dimmed?: boolean;
  collapsible?: boolean;
}>) {
  if (players.length === 0) {
    return null;
  }

  const cards = (
    <ul className="flex flex-col gap-2">
      {players.map(player => (
        <PlayerCard
          key={player.id}
          player={player}
          onToggle={onToggle}
          onDelete={onDelete}
          onRename={onRename}
          actionLabel={actionLabel}
          dimmed={dimmed}
        />
      ))}
    </ul>
  );

  if (collapsible) {
    return (
      <details className="group flex flex-col">
        <summary
          className={`sticky top-0 z-10 flex cursor-pointer list-none items-center gap-1.5 bg-[var(--background)] pt-1 pb-2 ${headingClass}`}
        >
          <ChevronRightIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
          {title} · {players.length}
        </summary>
        {cards}
      </details>
    );
  }

  return (
    <section className="flex flex-col">
      <h2
        className={`sticky top-0 z-10 bg-[var(--background)] pt-1 pb-2 ${headingClass}`}
      >
        {title} · {players.length}
      </h2>
      {cards}
    </section>
  );
}
