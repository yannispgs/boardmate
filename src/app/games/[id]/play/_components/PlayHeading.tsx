import type { ReactNode } from "react";

/**
 * The line over the play block: « Préparation » and the setup steps while the
 * table sets the box up, then where the game is — or nothing at all, for a
 * table that never advances a turn: « Tour 1 » would sit there all game.
 */
export function PlayHeading({
  preparing,
  setup,
  progress,
}: Readonly<{
  preparing: boolean;
  /** The « Mise en place » button, shown under « Préparation ». */
  setup: ReactNode;
  /** Where the game is, or null for a game with no turn to count. */
  progress: string | null;
}>) {
  if (preparing) {
    return (
      <div className="flex flex-col items-center gap-3">
        <p className="text-sm uppercase tracking-wide text-zinc-400">
          Préparation
        </p>
        {setup}
      </div>
    );
  }

  return progress === null ? null : (
    <p className="text-sm uppercase tracking-wide text-zinc-400">{progress}</p>
  );
}
