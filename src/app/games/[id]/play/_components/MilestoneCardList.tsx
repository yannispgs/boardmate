import type { PlayerId } from "@/lib/domain";
import type { MilestoneRow } from "@/lib/game/milestones";

import { MilestoneCard } from "./MilestoneCard";

/** Every milestone the game offers, in the rulebook's order (see `milestoneRows`). */
export function MilestoneCardList({
  rows,
  seats,
  priced,
  disabled,
  onChange,
  onPoints,
}: Readonly<{
  rows: MilestoneRow[];
  seats: ReadonlyArray<{ id: PlayerId; name: string }>;
  /** Each says what it pays before it is taken (see `MilestoneCard`). */
  priced: boolean;
  disabled: boolean;
  onChange: (milestoneKey: string, playerId: PlayerId | null) => void;
  onPoints: (milestoneKey: string, points: number) => void;
}>) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(row => (
        <MilestoneCard
          key={row.key}
          row={row}
          seats={seats}
          priced={priced}
          disabled={disabled}
          onChange={playerId => onChange(row.key, playerId)}
          onPoints={points => onPoints(row.key, points)}
        />
      ))}
    </ul>
  );
}
