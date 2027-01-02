import type { ReactNode } from "react";

/**
 * The line over the play block: « Préparation » and the setup steps while the
 * table sets the box up, then where the game is — or nothing at all, for a
 * table that never advances a turn: « Tour 1 » would sit there all game. Once
 * the party is stopped, « Scores à saisir »: the lap it stopped on is no
 * longer news.
 */
export function PlayHeading({
  preparing,
  stopped,
  setup,
  progress,
}: Readonly<{
  preparing: boolean;
  /** The party is stopped and waits for its points. */
  stopped: boolean;
  /** What setting the box up takes, shown under « Préparation ». */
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
        <div className="flex flex-wrap justify-center gap-2 empty:hidden">
          {setup}
        </div>
      </div>
    );
  }

  if (stopped) {
    return (
      <p className="text-sm uppercase tracking-wide text-amber-500">
        Scores à saisir
      </p>
    );
  }

  return progress === null ? null : (
    <p className="text-sm uppercase tracking-wide text-zinc-400">{progress}</p>
  );
}
