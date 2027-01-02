"use client";

import type { PhaseSpec, PopulatedGame, RoundGoal } from "@/lib/domain";
import { needsPhaseButton, nextPhase } from "@/lib/game/phase";
import type { ScoreDirection } from "@/lib/game/scoring";
import { stageGoalLabel, stageScores } from "@/lib/game/stage";
import { countDraftForm } from "@/lib/ui/count-draft";
import { LaunchControl } from "./LaunchControl";
import type { SeasonStep } from "./NextTurnControl";
import { namedPlayers } from "./named-players";
import { PastGoalCorrection } from "./PastGoalCorrection";
import { PhaseControls } from "./PhaseControls";
import { StageBoard } from "./StageBoard";
import type { EndOutcomeRequest } from "./stage-tallies";
import { TurnControls } from "./TurnControls";
import type { StageGoalLog } from "./use-stage-goals";
import type { StageLaps } from "./use-stage-laps";

/**
 * What the table acts on at the bottom of the play screen: the turn controls,
 * the button that closes a simultaneous phase, or — for a game with no turns to
 * speak of — the manche board. All three give way to the end-of-game score
 * form, so this renders nothing once that is open.
 *
 * It lives in its own file because it is the one place on the screen where four
 * shapes of game meet, and every game the app learns adds a branch. Left inline
 * it was the play screen's centre of gravity, and reading the screen meant
 * reading it first.
 */
export function PlayControls({
  game,
  goals,
  laps,
  phases,
  phase,
  phaseSwapping,
  stageLabel,
  direction,
  error,
  catalogue,
  atFinalTurn,
  atStageEnd,
  entryOpen,
  preparing,
  onLaunch,
  timed,
  byHand,
  generations,
  busy,
  onNext,
  onPass,
  season,
  onBack,
  onEndPhase,
  onNextStage,
  onStageClosed,
  onEnd,
  onHoldClock,
}: Readonly<{
  game: PopulatedGame;
  goals: StageGoalLog;
  /** The laps of a manche counted by the table, or null. */
  laps: StageLaps | null;
  /** The phases this game is played in, or null for a game with none. */
  phases: PhaseSpec[] | null;
  /** The phase being played, or null. */
  phase: PhaseSpec | null;
  /** The two clocks are still crossing: closing another phase has to wait. */
  phaseSwapping: boolean;
  /** What the box calls a stage — « Génération », « Manche ». */
  stageLabel: string;
  direction: ScoreDirection;
  /** What the screen has to say, for the recap that covers it. */
  error: string | null;
  /** Every goal tile the game can be set up with, extensions included. */
  catalogue: RoundGoal[];
  atFinalTurn: boolean;
  atStageEnd: boolean;
  /** The end-of-game score form is open and owns the screen. */
  entryOpen: boolean;
  /** The table is still setting up: launching is all there is to do. */
  preparing: boolean;
  onLaunch: () => void;
  /** The app puts a clock on this game at all. */
  timed: boolean;
  /** The table closes its own manches (Odin, Papayoo). */
  byHand: boolean;
  /** Somebody can step out of the generation early (Terraforming Mars). */
  generations: boolean;
  busy: boolean;
  onNext: () => Promise<void>;
  onPass: () => void;
  /** The season the player up may open, or null for a game with no seasons. */
  season: SeasonStep | null;
  /** Null while there is no turn to hand back (see `undoableTurn`). */
  onBack: (() => void) | null;
  onEndPhase: (closing: PhaseSpec) => void;
  onNextStage: (closed: number) => Promise<boolean>;
  /** A manche the table closes itself has just been written down. */
  onStageClosed: () => void;
  onEnd: (request: EndOutcomeRequest) => Promise<void>;
  /** Holds the clock while points are being written down. */
  onHoldClock: (hold: boolean) => void;
}>) {
  if (entryOpen) {
    return null;
  }

  if (preparing) {
    return <LaunchControl disabled={busy} onLaunch={onLaunch} />;
  }

  // A game whose manches the table closes itself (Odin, Phase 10) is played
  // from its tally board — even with a clock on its manche: the board's own
  // « Fin de la manche » is what stops it.
  if (byHand) {
    // A manche in several phases (Luz: the bets, then the tricks) closes each
    // but the last on its own; only the last one asks for the points.
    const following = nextPhase(phases, game.phase);

    return (
      <StageBoard
        game={game}
        goals={goals}
        laps={laps}
        stageLabel={stageLabel}
        direction={direction}
        error={error}
        disabled={busy || goals.busy || phaseSwapping}
        phaseEnd={
          phase === null || following === null
            ? null
            : {
                nextLabel: following.label,
                onEndPhase: () => {
                  onEndPhase(phase);
                },
              }
        }
        onNextStage={onNextStage}
        onStageClosed={onStageClosed}
        onEnd={onEnd}
        onHoldClock={onHoldClock}
      />
    );
  }

  // A phase everybody plays at once has no turn to advance, so the table closes
  // the phase itself instead.
  if (phase !== null && needsPhaseButton(phase)) {
    return (
      <PhaseControls
        nextLabel={
          nextPhase(phases, game.phase)?.label ??
          `${stageLabel} ${game.stage + 1}`
        }
        disabled={busy || phaseSwapping}
        onEndPhase={() => {
          onEndPhase(phase);
        }}
      />
    );
  }

  // Untimed and not counted in manches either (Papayoo): nothing happens
  // between sitting down and writing the score, so the screen offers nothing
  // but the end-of-game form below.
  if (!timed && !byHand) {
    return null;
  }

  return (
    <>
      <TurnControls
        draftForm={countDraftForm(game.id, `stage.${game.stage}.close`)}
        atFinalTurn={atFinalTurn}
        atStageEnd={atStageEnd}
        goalScores={stageScores(game.stages[game.stage - 1], catalogue)}
        stage={game.stage}
        stageLabel={stageLabel}
        goalLabel={stageGoalLabel(game.stages[game.stage - 1], catalogue)}
        players={namedPlayers(game)}
        entered={goals.entered(game.stage)}
        disabled={busy || goals.busy}
        onNext={onNext}
        onPass={generations ? onPass : null}
        season={season}
        onBack={onBack}
        onScoreGoal={points => goals.save(game.stage, points)}
        onHoldClock={onHoldClock}
      />
      <PastGoalCorrection
        game={game}
        goals={goals}
        stageLabel={stageLabel}
        catalogue={catalogue}
        disabled={busy || goals.busy}
        onHoldClock={onHoldClock}
      />
    </>
  );
}
