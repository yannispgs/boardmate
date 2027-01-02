"use client";

import type { EndFate, PlayerId } from "@/lib/domain";
import { FateCard } from "./FateCard";

/** How the party ended for each player, one card each, in seat order. */
export function FateCardList({
  players,
  fates,
  camp,
  chosen,
  disabled,
  onPick,
}: Readonly<{
  players: ReadonlyArray<{ id: PlayerId; name: string }>;
  /** The fates the winning camp allows. */
  fates: EndFate[];
  /** The winning camp, by its key. */
  camp: string | null;
  /** Each player's fate so far, by its key. */
  chosen: Readonly<Record<string, string>>;
  disabled: boolean;
  onPick: (id: PlayerId, fate: string) => void;
}>) {
  return (
    <div className="flex flex-col gap-3">
      {players.map(p => (
        <FateCard
          key={p.id}
          name={p.name}
          fates={fates}
          camp={camp}
          chosen={chosen[p.id]}
          disabled={disabled}
          onPick={fate => onPick(p.id, fate)}
        />
      ))}
    </div>
  );
}
