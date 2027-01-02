import { CategoryIcon } from "@/components/CategoryIcon";
import { NumberStepper } from "@/components/NumberStepper";
import { fieldClass } from "@/components/ui";
import type { PlayerId } from "@/lib/domain";
import type { MilestoneRow } from "@/lib/game/milestones";
import { pointsText } from "./points-text";

/** The table, reduced to what naming a claimer needs. */
type Seats = ReadonlyArray<{ id: PlayerId; name: string }>;

/** What the picker calls the empty choice — a milestone nobody has taken. */
const NOBODY = "— Personne —";

/** The most a claim may be set to: two figures, as on the score sheet. */
const MAX_POINTS = 99;

/**
 * One milestone: its drawing, its name, what it takes, and a picker naming who
 * has it.
 *
 * A picker rather than one button per player: five seats of buttons wrap onto
 * three lines and push the next milestone off the screen, where a closed picker
 * is one line whatever the table's size. It also gives « personne » and « the
 * other player » the same gesture as claiming — the wrong name gets picked, and
 * correcting it shouldn't be a different control.
 */
export function MilestoneCard({
  row,
  seats,
  priced,
  disabled,
  onChange,
  onPoints,
}: Readonly<{
  row: MilestoneRow;
  seats: Seats;
  /**
   * Milestones of this game are not all worth the same: each says what it pays
   * before anybody holds it. Otherwise only a taken one does.
   */
  priced: boolean;
  /** A write is already in flight — no second change until it lands. */
  disabled: boolean;
  onChange: (playerId: PlayerId | null) => void;
  onPoints: (points: number) => void;
}>) {
  const claimed = row.claimedBy !== null;

  return (
    <li className="flex flex-col gap-1.5 border-b border-black/5 pb-3 last:border-0 last:pb-0 dark:border-white/10">
      <div className="flex items-center gap-2">
        {row.icon === null ? null : (
          <span
            // Bigger than the text beside it, and coloured: the drawing is what
            // the eye lands on first when the panel is opened to check one
            // milestone out of five. Its colour comes from the catalogue, so a
            // game that replaces its milestones brings its own.
            style={row.color === null ? undefined : { color: row.color }}
            className="shrink-0 text-indigo-600 dark:text-indigo-300"
          >
            <CategoryIcon id={row.icon} title={row.label} className="h-7 w-7" />
          </span>
        )}

        <span className="font-medium">{row.label}</span>

        {claimed ? (
          <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-indigo-600 dark:text-indigo-300">
            {`+${row.points}`}
          </span>
        ) : null}

        {priced && !claimed ? (
          <span className="ml-auto shrink-0 text-sm tabular-nums text-zinc-500 dark:text-zinc-400">
            {pointsText(row.points)}
          </span>
        ) : null}
      </div>

      {row.hint === "" ? null : (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{row.hint}</p>
      )}

      <select
        aria-label={`Preneur — ${row.label}`}
        value={row.claimedBy ?? ""}
        // Nobody is the empty value, so the picker has a way back to it.
        onChange={e => onChange((e.target.value || null) as PlayerId | null)}
        // Closed once the game has given out its last one: the remaining
        // milestones stay listed, as the board still shows them, but greyed.
        disabled={disabled || (!claimed && !row.open)}
        className={`${fieldClass} w-full bg-transparent disabled:opacity-50`}
      >
        <option value="">{NOBODY}</option>

        {seats.map(seat => (
          <option key={seat.id} value={seat.id}>
            {seat.name}
          </option>
        ))}

        {/* A claimer who has since left the table still has to read back. */}
        {claimed && !seats.some(s => s.id === row.claimedBy) ? (
          <option value={row.claimedBy as string}>Joueur retiré</option>
        ) : null}
      </select>

      {/* Some special events are only worth what the city makes of them. */}
      {claimed && row.drawn ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-zinc-500 dark:text-zinc-400">Points</span>
          <NumberStepper
            label={`Points — ${row.label}`}
            value={row.points}
            max={MAX_POINTS}
            // The claim has to be in before its points can be set.
            disabled={disabled}
            onChange={points => onPoints(Math.min(points, MAX_POINTS))}
          />
        </div>
      ) : null}
    </li>
  );
}
