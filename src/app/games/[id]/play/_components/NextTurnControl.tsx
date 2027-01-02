"use client";

import { HoldButton } from "@/components/HoldButton";

/** What the turn controls offer in a game played in seasons. */
export interface SeasonStep {
  /** Ends the turn and opens the next season; null in the last one. */
  onOpen: (() => void) | null;
}

/** The outlined, held button beside « Tour suivant », a third of the width. */
const SIDE_CLASS =
  "flex-1 flex-col gap-1 rounded-xl border border-zinc-300 px-2 py-2 leading-none font-semibold text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800";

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
 * In a game played in seasons (Everdell) that way out is the next season rather
 * than the pass, and sits to the **right** of « Tour suivant »: it goes on, and
 * further. Held as well, since it moves two things at once. Passing is a thing
 * of the last season only, and takes the same place there.
 *
 * « Tour précédent », a bare ↶ at the head of the row, is the way back from a
 * « Tour suivant » pressed by mistake. Its ring sits under the arrow rather
 * than beside it, so the button stays narrow enough for three abreast. Held
 * too: a tap that undoes a tap would only move the mistake one button along.
 */
export function NextTurnControl({
  atFinalTurn,
  disabled,
  nextLabel,
  stageGoalLabel = "Noter l'objectif de la manche",
  onNext,
  onPass,
  season = null,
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
  /** The season the player up may open, or null for a game with no seasons. */
  season?: SeasonStep | null;
  /** Null while there is no turn to hand back (see `undoableTurn`). */
  onBack?: (() => void) | null;
  /**
   * Set on the last turn of a stage that is also the game's last: the goal is
   * still scored, but there is no next stage to move on to.
   */
  onStageGoal?: (() => void) | null;
}>) {
  const back =
    onBack === null ? null : (
      <HoldButton
        onHold={onBack}
        disabled={disabled}
        label="Tour précédent"
        className="shrink-0 flex-col gap-0.5 rounded-xl border border-zinc-300 px-2.5 py-1.5 text-xl leading-none text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-800"
      >
        <span aria-hidden="true">↶</span>
      </HoldButton>
    );

  const pass =
    onPass === null ? null : (
      <HoldButton
        onHold={onPass}
        disabled={disabled}
        className={`${SIDE_CLASS} text-base`}
      >
        <span>Passe</span>
      </HoldButton>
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
    <div className="flex w-full max-w-sm items-stretch gap-2">
      {/* Side by side: ↶, then "Passe" at a third of the width — the way out,
          not the way on, and the size says so before the label does. */}
      {back}

      {season === null ? pass : null}

      {/* Wrapped, not passed straight through: the click event would otherwise
          land as the handler's first argument. */}
      <button
        type="button"
        onClick={() => onNext()}
        disabled={disabled}
        className="flex-[2] rounded-xl bg-indigo-600 px-3 py-4 text-lg font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
      >
        {nextLabel ?? "Tour suivant →"}
      </button>

      {season?.onOpen ? (
        <HoldButton
          onHold={season.onOpen}
          disabled={disabled}
          className={`${SIDE_CLASS} text-sm`}
        >
          <span>Saison suivante</span>
        </HoldButton>
      ) : null}

      {season !== null && season.onOpen === null ? pass : null}
    </div>
  );
}
