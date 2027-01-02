"use client";

import { useState } from "react";

import type { PopulatedGame } from "@/lib/domain";
import type { ScoreDirection } from "@/lib/game/scoring";
import { closedStages } from "@/lib/game/stage-tally";
import { countDraftForm } from "@/lib/ui/count-draft";

import { StageDetail } from "../../../_components/StageDetail";
import { BetPointsPrompt } from "./BetPointsPrompt";
import { LapCounter } from "./LapCounter";
import { namedPlayers } from "./named-players";
import { PastStageCardList } from "./PastStageCardList";
import { PhaseControls } from "./PhaseControls";
import { StagePointsPrompt } from "./StagePointsPrompt";
import { StageRecap } from "./StageRecap";
import { type EndOutcomeRequest, stageTally } from "./stage-tallies";
import { useClockHold } from "./use-clock-hold";
import type { StageGoalLog } from "./use-stage-goals";
import type { StageLaps } from "./use-stage-laps";

/**
 * The whole play screen of a game counted manche by manche (Odin, Phase 10,
 * Luz).
 *
 * Nobody is « up »: such a game runs on the table's own say-so, and the thing
 * the app can usefully hold is the tally. So the screen is the standings and
 * the one button that closes a manche — points in, recap out, and the game
 * stops itself when the tally says so: a total reaching the bar in Odin, the
 * last phase cleared in Phase 10, the fourth donne in Luz. How each reads its
 * manches is {@link stageTally}'s business.
 */
export function StageBoard({
  game,
  goals,
  laps,
  stageLabel,
  direction,
  error,
  disabled,
  phaseEnd,
  onNextStage,
  onStageClosed,
  onEnd,
  onHoldClock,
}: Readonly<{
  game: PopulatedGame;
  goals: StageGoalLog;
  /** The laps of the manche, counted by the table — null where nobody counts. */
  laps: StageLaps | null;
  /** What the box calls a stage (« Manche »). */
  stageLabel: string;
  /** Which end of the standings wins — the lowest total, in Odin. */
  direction: ScoreDirection;
  /** What the screen has to say, repeated on the recap that covers it. */
  error: string | null;
  disabled: boolean;
  /**
   * The phase to close before the manche can be (Luz: the bets, before the
   * tricks), and what it gives way to — null on the manche's last phase, or
   * for a game whose manche is all one.
   */
  phaseEnd: { nextLabel: string; onEndPhase: () => void } | null;
  /** Opens the manche after `closed`. Returns whether it is open. */
  onNextStage: (closed: number) => Promise<boolean>;
  /**
   * The manche being played has just been written down — where a game that
   * times its manches banks the clock.
   */
  onStageClosed: () => void;
  /** Ends the game on what the manches added up to. */
  onEnd: (request: EndOutcomeRequest) => Promise<void>;
  /** Holds the clock while points are being written down. */
  onHoldClock: (hold: boolean) => void;
}>) {
  // The manche whose points are open for entry: the one being closed, or an
  // earlier one being put right. Null when the form is shut.
  const [entryStage, setEntryStage] = useState<number | null>(null);
  // The manche the recap is showing, which is the one that just closed — the
  // game may already have moved on by the time it is dismissed.
  const [recapStage, setRecapStage] = useState<number | null>(null);

  useClockHold(entryStage !== null, onHoldClock);

  const players = namedPlayers(game);
  const tally = stageTally(game, players, direction);
  const unit = stageLabel.toLowerCase();
  const past = closedStages(goals.scores, game.stage);
  const stopped = recapStage !== null && tally.stops(goals.scores, recapStage);
  const bet = game.boardgame.stages?.bet;
  // Closing the manche being played and putting an older one right do not
  // start from the same figures: a draft apiece.
  const entryKind = entryStage === game.stage ? "close" : "fix";
  const draftForm =
    entryStage === null
      ? undefined
      : countDraftForm(game.id, `stage.${entryStage}.${entryKind}`);

  /** Writes a manche down: the one being closed, or an older one put right. */
  async function saveEntry(
    stage: number,
    points: Parameters<StageGoalLog["save"]>[1],
  ) {
    setEntryStage(null);

    // Nothing written: the manche is still to be closed, points and all.
    if (!(await goals.save(stage, points))) {
      return;
    }

    // Only the manche that just ended calls the table round to read the
    // standings out; correcting an old one puts them right where they stand,
    // in a game that has long moved on.
    if (stage === game.stage) {
      onStageClosed();
      setRecapStage(stage);
    }
  }

  // The recap stays up when the write fails: shut, it would leave the table on
  // a manche it has already counted.
  async function openNextStage(closed: number) {
    if (await onNextStage(closed)) {
      setRecapStage(null);
    }
  }

  return (
    <>
      <div className="flex w-full max-w-sm flex-col gap-3">
        {/* The controls first, right under the clock: they are what the table
            reaches for during the manche, and the standings below are only
            read between two of them — nobody should scroll to end a manche. */}
        {laps === null ? null : <LapCounter laps={laps} disabled={disabled} />}

        {/* The points are only written once the manche is played out, so an
            earlier phase hands on to the next one instead. */}
        {phaseEnd === null ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setEntryStage(game.stage)}
            className="rounded-xl bg-indigo-600 px-4 py-3 font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
          >
            Fin de la {unit} {game.stage} →
          </button>
        ) : (
          <PhaseControls
            nextLabel={phaseEnd.nextLabel}
            disabled={disabled}
            onEndPhase={phaseEnd.onEndPhase}
          />
        )}

        <p className="text-sm text-zinc-500 dark:text-zinc-400">{tally.note}</p>

        {/* Once the last manche is in, the standings would give the result
            away through the recap's backdrop: the reveal is the one place
            the table learns it (owner, 2026-11-02). */}
        {stopped ? null : (
          <>
            {tally.board(goals.scores, game.stage, false)}

            <StageDetail
              players={players}
              scores={goals.scores}
              stages={game.boardgame.stages}
              fixed={game.ladderFixed === true}
            />

            <PastStageCardList
              closed={past}
              stageLabel={stageLabel}
              players={players}
              disabled={disabled}
              onEdit={setEntryStage}
            />
          </>
        )}
      </div>

      {entryStage !== null && bet !== undefined ? (
        <BetPointsPrompt
          draftForm={draftForm}
          stage={entryStage}
          stageLabel={stageLabel}
          players={players}
          bet={bet}
          initial={goals.entered(entryStage)}
          initialHedged={goals.hedged(entryStage)}
          validate={entries => tally.validate(entries, entryStage)}
          disabled={disabled}
          confirmLabel="Valider"
          onConfirm={points => void saveEntry(entryStage, points)}
          onCancel={() => setEntryStage(null)}
        />
      ) : null}

      {entryStage === null || bet !== undefined ? null : (
        <StagePointsPrompt
          draftForm={draftForm}
          stage={entryStage}
          stageLabel={stageLabel}
          intro={tally.intro}
          players={players}
          initial={goals.entered(entryStage)}
          initialCleared={goals.cleared(entryStage)}
          rungs={tally.rungs(goals.scores, entryStage)}
          validate={entries => tally.validate(entries, entryStage)}
          max={tally.max}
          step={tally.step}
          disabled={disabled}
          confirmLabel="Valider"
          onConfirm={points => void saveEntry(entryStage, points)}
          onCancel={() => setEntryStage(null)}
        />
      )}

      {recapStage === null ? null : (
        <StageRecap
          stage={recapStage}
          stageLabel={stageLabel}
          board={tally.board(goals.scores, recapStage, true)}
          stopNote={tally.stopNote}
          stopped={stopped}
          error={error}
          disabled={disabled}
          onNext={() => void openNextStage(recapStage)}
          onEnd={() => void onEnd(tally.end(goals.scores))}
        />
      )}
    </>
  );
}
