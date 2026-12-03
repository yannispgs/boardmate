"use client";

import { useEffect, useState } from "react";

import { HoldButton } from "@/components/HoldButton";

/**
 * Hands the table over to the next player — or, on the last turn of a
 * fixed-length game, says so instead: there is nothing left to advance to and
 * the points are counted from here.
 *
 * A game played in generations offers a second way out of the turn: passing,
 * which ends the current player's generation. He is skipped until everyone has
 * passed and the next generation opens. Since that cannot be undone, passing
 * takes a **held** press rather than a tap — see {@link HoldButton}.
 *
 * « Tour précédent », a bare ↶ under the row, is the way back from a « Tour
 * suivant » pressed by mistake. Nothing on it says it must be held, so a tap
 * says it, for a moment, underneath. Under it rather than beside it: three buttons
 * abreast leave « Tour suivant » no room on a narrow phone. Held too: a tap that undoes a tap would only
 * move the mistake one button along.
 */
export function NextTurnControl({
  atFinalTurn,
  disabled,
  nextLabel,
  stageGoalLabel = "Noter l'objectif de la manche",
  onNext,
  onPass,
  onBack = null,
  onStageGoal,
}: Readonly<{
  atFinalTurn: boolean;
  disabled: boolean;
  /** What the button says, when the turn ends something bigger than itself. */
  nextLabel?: string;
  /**
   * What closing the last manche is called. Noting its goal, normally — but a
   * manche laid with « Pas d'objectif » has none to note, only an end.
   */
  stageGoalLabel?: string;
  onNext: () => void;
  /** Null for a game with no generations, where nobody can pass. */
  onPass: (() => void) | null;
  /** Null while there is no turn to hand back (see `undoableTurn`). */
  onBack?: (() => void) | null;
  /**
   * Set on the last turn of a stage that is also the game's last: the goal is
   * still scored, but there is no next stage to move on to.
   */
  onStageGoal?: (() => void) | null;
}>) {
  const [tapped, setTapped] = useState(false);

  useEffect(() => {
    if (!tapped) {
      return;
    }

    const timer = setTimeout(() => setTapped(false), 2500);

    return () => clearTimeout(timer);
  }, [tapped]);

  const back =
    onBack === null ? null : (
      <div className="flex flex-col items-center gap-1">
        <HoldButton
          onHold={onBack}
          onTooShort={() => setTapped(true)}
          disabled={disabled}
          label="Tour précédent"
          className="h-11 gap-1.5 rounded-full border border-zinc-300 px-3 text-xl text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <span aria-hidden="true">↶</span>
        </HoldButton>
        {tapped ? (
          <p role="status" className="text-xs text-zinc-500 dark:text-zinc-400">
            Maintenir pour revenir au tour précédent
          </p>
        ) : null}
      </div>
    );

  if (atFinalTurn) {
    return (
      <div className="flex flex-col items-center gap-3">
        <p className="text-center text-sm font-semibold text-amber-600 dark:text-amber-400">
          Dernier tour — terminez la partie pour compter les points.
        </p>

        {onStageGoal ? (
          <button
            type="button"
            onClick={onStageGoal}
            disabled={disabled}
            className="rounded-xl border border-zinc-300 px-5 py-3 text-base font-semibold text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {stageGoalLabel}
          </button>
        ) : null}

        {back}
      </div>
    );
  }

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-3">
      {/* Side by side, "Passe" on the left at a third of the width: it is the
          way out, not the way on, and the size says so before the label does. */}
      <div className="flex w-full items-stretch gap-3">
        {onPass === null ? null : (
          <HoldButton
            onHold={onPass}
            disabled={disabled}
            className="flex-1 gap-2 rounded-xl border border-zinc-300 px-3 py-3 text-base font-semibold text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <span className="flex flex-col items-center leading-tight">
              <span>Passe</span>
              <span className="text-xs font-normal opacity-60">maintenir</span>
            </span>
          </HoldButton>
        )}

        {/* Wrapped, not passed straight through: the click event would otherwise
          land as the handler's first argument. */}
        <button
          type="button"
          onClick={() => onNext()}
          disabled={disabled}
          className="flex-[2] rounded-xl bg-indigo-600 px-6 py-4 text-lg font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {nextLabel ?? "Tour suivant →"}
        </button>
      </div>

      {back}
    </div>
  );
}
