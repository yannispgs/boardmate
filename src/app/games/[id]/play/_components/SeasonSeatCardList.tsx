import type { PlayerId } from "@/lib/domain";
import type { SeasonSeat } from "@/lib/game/seasons";

import { SeasonSeatCard } from "./SeasonSeatCard";

/** The most cards one row holds: a fifth would cut « Printemps » short. */
const PER_ROW = 4;

/** The columns of the strip: one row up to four players, rows of three past that. */
function columns(count: number): number {
  return count > PER_ROW ? PER_ROW - 1 : count;
}

/** Every player of the table, in seat order, side by side. */
export function SeasonSeatCardList({
  seats,
  seasons,
  disabled,
  onCorrect,
}: Readonly<{
  seats: SeasonSeat[];
  seasons: string[];
  disabled: boolean;
  onCorrect: (id: PlayerId) => void;
}>) {
  return (
    <ul
      className="grid w-full max-w-sm gap-1.5"
      style={{
        gridTemplateColumns: `repeat(${columns(seats.length)}, minmax(0, 1fr))`,
      }}
    >
      {seats.map(seat => (
        <SeasonSeatCard
          key={seat.id}
          seat={seat}
          seasons={seasons}
          disabled={disabled}
          onCorrect={() => onCorrect(seat.id)}
        />
      ))}
    </ul>
  );
}
