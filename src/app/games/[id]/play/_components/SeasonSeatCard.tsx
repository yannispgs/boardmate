import { PencilIcon } from "@/components/icons";
import type { SeasonSeat } from "@/lib/game/seasons";

/**
 * One player of a game played in seasons: the season they are in, in words and
 * as how far along the year they are, and the turns they have played. The whole
 * card is the way to correct the season, which the pencil says.
 */
export function SeasonSeatCard({
  seat,
  seasons,
  disabled,
  onCorrect,
}: Readonly<{
  seat: SeasonSeat;
  /** The seasons of the game, in order. */
  seasons: string[];
  disabled: boolean;
  onCorrect: () => void;
}>) {
  const tone = seat.up
    ? "border-indigo-500 bg-indigo-500/10"
    : "border-black/10 dark:border-white/15";

  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onCorrect}
        disabled={disabled}
        aria-label={`Corriger la saison de ${seat.name} (${seat.seasonLabel})`}
        className={`flex h-full w-full flex-col gap-1 rounded-lg border px-1.5 py-1.5 text-left transition ${tone} ${seat.passed ? "opacity-50" : ""}`}
      >
        <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">
          {seat.name}
        </span>

        <span className="truncate text-[13px] leading-tight font-semibold">
          {seat.seasonLabel}
        </span>

        <span className="flex gap-0.5" aria-hidden="true">
          {seasons.map((label, i) => (
            <span
              key={label}
              className={`h-1 flex-1 rounded-full ${
                i < seat.season
                  ? "bg-indigo-500"
                  : "bg-black/10 dark:bg-white/15"
              }`}
            />
          ))}
        </span>

        <span className="flex items-center justify-between gap-1 text-xs tabular-nums">
          <span className="truncate">{turnsPlayed(seat)}</span>
          <PencilIcon className="h-3 w-3 shrink-0 text-zinc-400" />
        </span>
      </button>
    </li>
  );
}

/** « 7 tours », and « Passé · 7 » once the player is out. */
function turnsPlayed(seat: SeasonSeat): string {
  if (seat.passed) {
    return `Passé · ${seat.turns}`;
  }

  return `${seat.turns} tour${seat.turns > 1 ? "s" : ""}`;
}
