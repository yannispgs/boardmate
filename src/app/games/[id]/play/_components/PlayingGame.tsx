"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText } from "@/components/ErrorText";
import type { PhaseSpec, PlayerId, PopulatedGame } from "@/lib/domain";
import { composeGoals } from "@/lib/game/extensions";
import { gameProgress, playProgress } from "@/lib/game/game-progress";
import {
  advancePhase,
  currentPhase,
  needsPhaseButton,
  playedDraft,
  turnTimerApplies,
} from "@/lib/game/phase";
import { roundLimitFor } from "@/lib/game/round-limit";
import { scoreDirectionOf } from "@/lib/game/scoring";
import {
  announcesStage,
  isLastTurnOfStage,
  playCalendar,
  playedInOne,
} from "@/lib/game/stage";
import { stopsAtRoundEnd } from "@/lib/game/stop-condition";
import { type StopOffer, stopOffer } from "@/lib/game/stop-offer";
import { formatFor } from "@/lib/game/team-mode";
import { isFinalTurn, turnsPerRound, undoableTurn } from "@/lib/game/turn";
import { turnDurationForRound } from "@/lib/game/turn-schedule";
import { useFaq } from "@/lib/hooks/use-faq";
import { useOverlaysOpen } from "@/lib/hooks/use-overlays-open";
import { useTurnTimer } from "@/lib/hooks/use-turn-timer";
import { useWakeLock } from "@/lib/hooks/use-wake-lock";
import { getGameRepository } from "@/lib/repositories";
import { TurnMovedError } from "@/lib/repositories/errors";
import type { ClosingTurn } from "@/lib/repositories/types";
import { DimVeil } from "./DimVeil";
import { EndControls } from "./EndControls";
import { EndFlow } from "./EndFlow";
import { FaqPanel } from "./FaqPanel";
import { GameTieBreak } from "./GameTieBreak";
import { LastLapBanner } from "./LastLapBanner";
import { LeaveGuard } from "./LeaveGuard";
import { LiveScoreSection } from "./LiveScoreSection";
import { MilestonePanel } from "./MilestonePanel";
import { namedPlayers } from "./named-players";
import { PartyRank } from "./PartyRank";
import { PastGoalCorrection } from "./PastGoalCorrection";
import { PhaseBar } from "./PhaseBar";
import { PlayBlock } from "./PlayBlock";
import { PlayControls } from "./PlayControls";
import { PlayHeading } from "./PlayHeading";
import { PlayStats } from "./PlayStats";
import { ResumeControl } from "./ResumeControl";
import { SeatOrderPanel } from "./SeatOrderPanel";
import { SessionFacts } from "./SessionFacts";
import { SessionStats } from "./SessionStats";
import { SetupButton } from "./SetupButton";
import { StageCard } from "./StageCard";
import { StopControl } from "./StopControl";
import { TimeHogBanner } from "./TimeHogBanner";
import { useChangeBeat } from "./use-change-beat";
import { useDiceLog } from "./use-dice-log";
import { useDimVeil } from "./use-dim-veil";
import { useEndFlow } from "./use-end-flow";
import { useLiveScores } from "./use-live-scores";
import { useMilestones } from "./use-milestones";
import type { PlayGame } from "./use-play-game";
import { usePlaySounds } from "./use-play-sounds";
import { usePreparation } from "./use-preparation";
import { useSessionGames } from "./use-session-games";
import { useStageGoals } from "./use-stage-goals";
import { useStageHold } from "./use-stage-hold";
import { useStageLaps } from "./use-stage-laps";
import { useStop } from "./use-stop";
import { useTimerSchedule } from "./use-timer-schedule";

/**
 * A game in progress. Takes the loaded game, so nothing below has to wonder
 * whether there is one: it drives the turn (who is up, the countdown, the dice)
 * and hands over to the end-of-game flow when the table stops playing.
 */
/** How long the two clocks take to cross — the `clock-layer` transition. */
const PHASE_FADE_MS = 500;

export function PlayingGame({
  game,
  play,
}: Readonly<{ game: PopulatedGame; play: PlayGame }>) {
  const repo = getGameRepository();
  const timer = useTurnTimer();

  const flow = useEndFlow(game, play, closingTurn);
  const stopper = useStop(game, play, timer, closingTurn);
  // « Terminer la partie » was pressed: the party is over, its points are not
  // counted yet. Nothing is played any more — the clock is held and the
  // controls give way to the score sheet.
  const stopped = game.status === "scoring";
  const live = useLiveScores(game, play);
  const dice = useDiceLog(game, play);
  const milestones = useMilestones(game);
  const goals = useStageGoals(game);
  // Taps on the score sheet's read-only goal line, which lights up the list of
  // manches that line is corrected from.
  const [goalLineTaps, setGoalLineTaps] = useState(0);
  // The evening this party belongs to. A party played on its own is a sitting
  // of one, so this is a single-row answer far more often than not.
  const sitting = useSessionGames(game.sessionId, game.id);

  usePlaySounds();

  // Read once for the whole screen: the panel and « Mise en place » show the
  // same entries, so a step written in one shows up in the other.
  const faq = useFaq();

  // Every goal tile the game can be set up with — the extensions' included, so
  // an Oceania tile still reads out by name during a game played with it.
  const catalogue = composeGoals(game.boardgame.roundGoals, game.extensions);

  // The clock is being set by hand: held until the correction is shut.
  const timerSchedule = useTimerSchedule(game);
  const [settingClock, setSettingClock] = useState(false);
  // Simultaneous games: the player the table is waiting on this round (tapped),
  // recorded when the round advances then cleared for the next round. The ref
  // holds when they were tapped, to time the wait (tap → advance).
  const [blockedById, setBlockedById] = useState<PlayerId | null>(null);
  const blockedAtRef = useRef<number | null>(null);

  // Keep the screen awake for the whole game, pauses included: a pause is
  // usually the table arguing over a rule or counting cards, precisely when the
  // phone must not lock. It sleeps again once the game ends or the screen is
  // left. Games without a timer are covered too, since they never "run".
  useWakeLock(game.status !== "ended");

  // Counting the points replaces the timer: the turn in progress stops where it
  // is, and that is what gets recorded when the game ends. Frozen further down
  // and not paused: filling in the sheet is not a pause the table took. A pause
  // already running when the count opens stops being timed here too, which is
  // why the clock is read now rather than when the count is handed in.
  const { entryOpen } = flow;
  const counting = entryOpen || flow.tieOpen || flow.phase !== "play";
  const countedClock = useRef<CountedClock | null>(null);
  const { elapsedS: clockS, pauseStats } = timer;
  useEffect(() => {
    countedClock.current = counting
      ? {
          elapsedS: clockS,
          pauses: pauseStats(),
          waitedSeconds: waitedFor(blockedById, blockedAtRef.current),
        }
      : null;
  }, [counting, clockS, pauseStats, blockedById]);

  const durationS = turnDurationForRound(timerSchedule.schedule, game.round);

  // How the game turns: in plain laps, in generations somebody steps out of, on
  // a calendar of stages laid out at launch (Wingspan's manches) — or in manches
  // the table closes itself, which have no turns to speak of (Odin).
  const stages = game.boardgame.stages;
  const generations = stages?.advance === "pass";
  const byHand = stages?.advance === "manual";
  // A game that times nothing has no play block and no turn to advance: the
  // screen is the tally board (Odin) or, with no stages either, the score sheet
  // and the button that opens it (Papayoo).
  const timed = game.boardgame.timed;

  // A stopped clock means the table is talking, not playing: the screen blacks
  // itself out so the phone stops lighting the room, and any touch brings it
  // back. A game that times nothing never pauses, and the score form stops the
  // clock on purpose — neither should go dark. Nor should a screen somebody is
  // reading: opening the FAQ or the stats pauses the clock too, and blacking
  // out over the panel that was just asked for is the opposite of helpful.
  const overlayOpen = useOverlaysOpen();
  const veil = useDimVeil(
    timed && !counting && !stopped && !overlayOpen && !timer.running,
  );

  // A stage that turns over on its own does it *to* the table, not because
  // somebody asked — so the clock waits to be told the change has been seen.
  // Frozen and not paused on purpose: a pause would be tallied on the first
  // player's turn as one the table never took, which is the same arbitrary
  // charge under another name.
  const announces = announcesStage(stages) && timed;
  const stageHoldMs = game.stageHoldS * 1000;
  const stageHold = useStageHold(game.stage, announces, stageHoldMs);
  const { preparing, launch } = usePreparation(game, play, timer);

  // Declared after the launch's reset on purpose: effects run in order, and the
  // reset lets go of the clock, which a count already open must hold again.
  const { setFrozen } = timer;
  useEffect(() => {
    setFrozen(
      preparing || stopped || stageHold.holding || counting || settingClock,
    );
  }, [
    preparing,
    stopped,
    stageHold.holding,
    counting,
    settingClock,
    setFrozen,
  ]);

  const scoring = game.boardgame.scoring;
  const direction = scoreDirectionOf(scoring);
  const stageLabel = gameProgress(game, stages).label;
  const calendar = playCalendar(
    stages?.advance,
    game.stages,
    roundLimitFor(game.boardgame, game.players.length),
  );

  // Fixed-length games (e.g. Cascadia's 20 rounds) end on the last seat of the
  // last round: no more turns, and the scoring UI takes over. Open-ended games
  // keep their end controls available throughout. A game on a calendar takes
  // its length from the calendar, not from the box.
  const roundLimit = calendar.roundLimit;
  const perRound = turnsPerRound(game.boardgame.turnMode, game.players.length);
  const atFinalTurn = isFinalTurn(game.turn, perRound, roundLimit);
  const { offer, canEnd } = endingOf(game, {
    preparing,
    stopped,
    timed,
    byHand,
    perRound,
    roundLimit,
    atFinalTurn,
  });

  // The table has just gone round for the last time this manche: the goal tile
  // is scored now, while the birds are still on the table.
  const atStageEnd =
    calendar.scheduled &&
    isLastTurnOfStage(game.turn, perRound, calendar.turnsPerStage);

  // Milestones are handed out during the game, from the left-edge panel — the
  // edge that belongs to the game on the table. Null for every game that has
  // none, which is every game but Terraforming Mars today.
  const milestoneSpec = game.boardgame.milestones;

  // A stage played in phases: which one the table is in, where it goes next,
  // and — on a drafted draw — which way the cards travel this generation. All
  // null / inert for a boardgame that declares no phases, which is every one
  // but Terraforming Mars today.
  const phases = game.boardgame.phases;
  const phase = currentPhase(phases, game.phase);
  const phaseOut = advancePhase(phases, game.phase);
  // « Phase terminée → » is dead while the write is in flight, but the two
  // clocks only start crossing once the reload has answered: without this, a
  // second tap during the cross-fade would close a phase nobody saw open.
  const phaseSwapping = useChangeBeat(game.phase, PHASE_FADE_MS);
  const draft = playedDraft(phase, game.drafting, game.stage);
  // Phase 10: the table counts the laps of each manche, for the stats.
  const laps = useStageLaps(
    game,
    stages?.ladder !== undefined && phase !== null ? phase.key : null,
  );

  function pickBlocked(id: PlayerId | null) {
    setBlockedById(id);
    blockedAtRef.current = waitStart(id);
  }

  // Overtime only exists against a countdown the table could see run out. A
  // phase timed by a stopwatch, or by nothing, shows no countdown: its turns
  // still record how long they took, but « over time » means nothing there.
  function overtimeOf(elapsedS: number) {
    return turnTimerApplies(phase) ? Math.max(0, elapsedS - durationS) : 0;
  }

  /**
   * The turn the game is ending on, which no « Tour suivant » will ever record.
   * Null when the table is not in a turn: nothing is timed, the manches are
   * closed by hand, or the phase is one everybody plays at once.
   */
  function closingTurn(): ClosingTurn | null {
    if (!timed || byHand || needsPhaseButton(phase)) {
      return null;
    }

    const clock = countedClock.current ?? {
      elapsedS: timer.elapsedS,
      pauses: timer.pauseStats(),
      waitedSeconds: waitedFor(blockedById, blockedAtRef.current),
    };

    return {
      elapsedSeconds: clock.elapsedS,
      pauseCount: clock.pauses.count,
      pauseDurationSeconds: clock.pauses.durationS,
      overtimeSeconds: overtimeOf(clock.elapsedS),
      turnMode: game.boardgame.turnMode,
      blockedById,
      waitedSeconds: clock.waitedSeconds,
      staged: stages?.advance !== undefined,
    };
  }

  async function handleNext(passing = false) {
    // Snapshot the finished turn's numbers, then restart the timer *immediately*
    // — the new turn's clock starts on the click, not when Supabase replies, so
    // the countdown never keeps ticking during the async persist.
    const elapsedS = timer.elapsedS;
    const pauses = timer.pauseStats();
    const overtimeS = overtimeOf(elapsedS);
    const waitedSeconds = waitedFor(blockedById, blockedAtRef.current);
    const blocked = blockedById;

    timer.reset();
    pickBlocked(null);

    await play.run("Impossible de passer au tour suivant.", async () => {
      try {
        await repo.advanceTurn(
          game.id,
          elapsedS,
          pauses.count,
          pauses.durationS,
          overtimeS,
          {
            turnMode: game.boardgame.turnMode,
            blockedById: blocked,
            waitedSeconds,
            advance: stages?.advance,
            passing,
            single: playedInOne(stages),
            shown: {
              turn: game.turn,
              stage: game.stage,
              phase: game.phase,
              playerId: game.currentPlayer?.id ?? null,
            },
            // The turns running out no longer ends the generation on a game
            // played in phases: there is still a phase after them.
            phaseOut: phases ? phaseOut : undefined,
            // …and the phase they were played in is banked with them, since no
            // button will ever close it.
            phaseKey: phase?.key,
          },
        );
      } catch (cause) {
        // The game is no longer where this phone shows it — another phone
        // played, or the answer to a first press was lost: nothing was
        // recorded, and the reload shows the turn on. Said out loud, or the
        // screen moving on would pass for the press having counted.
        if (!(cause instanceof TurnMovedError)) {
          throw cause;
        }

        // After the reload, which clears the message on its way in; a reload
        // that failed has its own.
        if (await play.reload()) {
          play.setError(cause.message);
        }

        return;
      }
      await play.reload();
    });
  }

  // Passing costs a player the rest of the generation and the app offers no way
  // back — the button it comes from has to be held down, so the deliberate press
  // is the confirmation and nothing more is asked here.
  //
  // On a game played as one generation (Everdell) the last player still in is
  // the last one to play at all: their pass stops the game for the points, the
  // way « Terminer la partie » does, their turn closing it. The server tells,
  // from the passes it holds rather than the ones this phone shows.
  function pass() {
    void handleNext(true);
  }

  /**
   * « Tour précédent »: the turn goes back to whoever just played it, and so
   * does the clock — what it had run, plus the seconds since the mistaken
   * press, which were that player's too. The pauses of the handed-back turn are
   * not brought back with it: only its active time is.
   */
  async function handleBack() {
    // Counted up to the moment the game is back in that player's hands, not
    // to the press: the round trip is their time too.
    const sinceS = timer.elapsedS;
    const pressedAt = Date.now();

    await play.run("Impossible de revenir au tour précédent.", async () => {
      const handedBackS = await repo.undoTurn(game.id, game.turn);

      if (handedBackS !== null) {
        const roundTripS = (Date.now() - pressedAt) / 1000;

        timer.setElapsed(handedBackS + sinceS + roundTripS);
      }

      await play.reload();
    });
  }

  const canGoBack =
    game.boardgame.turnMode !== "simultaneous" &&
    undoableTurn(game, game.turns) !== null;

  // Opening the next manche is the whole of a by-hand game's « turn »: nothing
  // was timed and nobody was up, so there is no turn to record — only one more
  // manche to deal.
  async function nextStage() {
    await play.run("Impossible d'ouvrir la manche suivante.", async () => {
      await repo.advanceStage(game.id);
      await play.reload();
    });
  }

  /**
   * Banks the clock of a manche the table closed itself (Phase 10's stopwatch):
   * the time goes to the manche just written down, and the clock starts afresh
   * for the next one — the deal included, which is part of playing it. A game
   * that times no manche (Odin) has no phase to bank.
   */
  async function bankStage(stage: number) {
    if (phase === null) {
      return;
    }

    const durationS = timer.elapsedS;

    timer.reset();

    await play.run(
      "Impossible d'enregistrer la durée de la manche.",
      async () => {
        await repo.endPhase(game.id, {
          stage,
          phaseKey: phase.key,
          durationS,
          // The next manche opens on its first phase again (Luz: the bets).
          next: { index: 0, stageEnds: false },
        });
      },
    );
  }

  /**
   * Closes a phase the table plays all at once, banking the stopwatch. The
   * clock restarts on the click, like a turn's, so the next phase is not timed
   * from whenever Supabase replies.
   */
  async function endPhase(closing: PhaseSpec) {
    const durationS = timer.elapsedS;

    timer.reset();

    await play.run("Impossible de terminer la phase.", async () => {
      await repo.endPhase(game.id, {
        stage: game.stage,
        phaseKey: closing.key,
        durationS,
        next: phaseOut,
      });
      await play.reload();
    });
  }

  // The phone counting the points asks before any link takes it away — from
  // the moment it opens the sheet, not once the database has answered.
  const leaveGuard = (
    <LeaveGuard
      active={flow.scoring.holder === "me" || flow.scoring.asking}
      onLeave={flow.scoring.release}
    />
  );

  // Counting the points takes over the whole screen, up to the recap.
  if (flow.outcome !== null && flow.phase !== "play") {
    return (
      <>
        {leaveGuard}
        <EndFlow
          game={game}
          flow={flow}
          outcome={flow.outcome}
          stageScores={goals.scores}
          disabled={play.busy}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col items-center gap-8">
      {leaveGuard}
      {stageHold.holding ? (
        <StageCard
          stage={game.stage}
          label={stageLabel}
          holdMs={stageHoldMs}
          onDismiss={stageHold.release}
        />
      ) : null}

      <TimeHogBanner
        players={game.players}
        turns={game.turns}
        round={game.round}
      />

      <LastLapBanner shown={live.lastLap} />

      <PhaseBar phases={phases} current={game.phase} draft={draft} />

      {/* Where a timed game says which lap it is on, an evening says which deal
          it is on — and now that any game can be dealt again, the two can be
          read one under the other. Silent on a party played on its own, which
          is most of them. */}
      <PartyRank games={sitting} gameId={game.id} />

      <PlayHeading
        preparing={preparing}
        stopped={stopped}
        setup={
          <SetupButton
            faq={faq}
            boardgame={game.boardgame}
            extensions={game.extensions}
          />
        }
        progress={
          timed || byHand
            ? playProgress(game, stages, game.stages, roundLimit)
            : null
        }
      />

      {/* The whole play block (who's up / countdown / dice) gives way to the
          score form once you end the game — and never shows at all for a game
          that times nothing. */}
      {entryOpen || stopped || !timed ? null : (
        <PlayBlock
          game={game}
          timer={timer}
          preparing={preparing}
          onLaunch={launch}
          durationS={durationS}
          onHoldClock={setSettingClock}
          timerSchedule={timerSchedule.schedule}
          onSchedule={timerSchedule.save}
          blockedById={blockedById}
          onPickBlocked={pickBlocked}
          dice={dice}
          closingRound={live.closingRound}
          phase={phase}
        />
      )}

      <ErrorText message={play.error} />
      <ErrorText message={goals.error} />

      <PlayControls
        preparing={preparing}
        onLaunch={launch}
        game={game}
        goals={goals}
        laps={laps}
        phases={phases}
        phase={phase}
        phaseSwapping={phaseSwapping}
        stageLabel={stageLabel}
        direction={direction}
        catalogue={catalogue}
        atFinalTurn={atFinalTurn}
        atStageEnd={atStageEnd}
        entryOpen={entryOpen || stopped}
        timed={timed}
        byHand={byHand}
        generations={generations}
        busy={play.busy}
        onNext={handleNext}
        onPass={pass}
        onBack={canGoBack ? () => void handleBack() : null}
        onEndPhase={closing => void endPhase(closing)}
        onNextStage={nextStage}
        onStageClosed={stage => void bankStage(stage)}
        onEnd={flow.finishTally}
      />

      <LiveScoreSection
        game={game}
        live={live}
        flow={flow}
        preparing={preparing}
        disabled={play.busy}
      />

      {/* Above everything the table only *reads*, and next to the controls it
          belongs with: counting the points is an action, and on an evening of
          several deals the blocks below grow deal after deal — leaving the one
          button that ends the party at the bottom of a page that gets longer
          every time it is used. */}
      <StopControl
        offer={offer}
        upName={upName(game)}
        elapsedS={timer.elapsedS}
        disabled={play.busy}
        onStop={() => void stopper.stop()}
      />

      {canEnd ? (
        <EndControls
          game={game}
          flow={flow}
          stopped={stopped}
          milestoneClaims={milestones.claims}
          stageScores={goals.scores}
          goalCorrection={
            <PastGoalCorrection
              game={game}
              goals={goals}
              stageLabel={stageLabel}
              catalogue={catalogue}
              pointed={goalLineTaps}
              disabled={play.busy || goals.busy}
            />
          }
          onGoalLineTap={() => setGoalLineTaps(n => n + 1)}
          // A manche corrected from the sheet is still being written: ending
          // now could book a sum the database then refuses.
          disabled={play.busy || goals.busy}
        />
      ) : null}

      {stopped ? (
        <ResumeControl
          game={game}
          // Not under the feet of a phone filling the score sheet.
          disabled={play.busy || entryOpen || flow.scoring.holder === "other"}
          onResume={() => void stopper.resume()}
        />
      ) : null}

      {/* Totals typed by the table go straight into the books, with no reveal
          to open the tie-break from: it opens over the form instead — so it
          stays right under the form it opens over. */}
      <GameTieBreak
        game={game}
        flow={flow}
        stageScores={goals.scores}
        disabled={play.busy}
      />

      {/* High up on purpose: on a table dealing party after party, « où on en
          est » is the whole reason to look at the phone between two deals. */}
      <SessionStats games={sitting} direction={direction} />

      {/* What the table would say out loud between two deals, under the figures
          that back it up. Silent on a short evening, and on a long one with
          nothing worth telling. */}
      <SessionFacts game={game} games={sitting} />

      <FaqPanel
        faq={faq}
        boardgame={game.boardgame}
        extensions={game.extensions}
      />

      <MilestonePanel
        spec={milestoneSpec}
        preparing={preparing}
        gameName={game.boardgame.name}
        seats={namedPlayers(game)}
        log={milestones}
      />

      <SeatOrderPanel
        gameId={game.id}
        boardgame={game.boardgame}
        turnsPlayed={game.turns.length}
        seats={game.players.map(p => ({
          id: p.playerId,
          name: p.player.name,
          team: p.team,
        }))}
        alternate={seatsAlternate(game)}
        onSaved={play.reload}
      />

      <PlayStats game={game} rolls={dice.rolls} />

      {/* Last, so the veil covers everything above it — including the tie-break
          that may be open when the table stops the clock to argue. */}
      <DimVeil veil={veil} elapsedS={timer.elapsedS} />
    </div>
  );
}

/** Whether this party seats its teams turn about, as its format asks. */
function seatsAlternate(game: PopulatedGame): boolean {
  if (game.mode !== "teams") {
    return false;
  }

  return (
    formatFor(game.boardgame.teamFormats, game.players.length)
      ?.alternateSeats ?? false
  );
}

/**
 * How the party may end from here: « Terminer la partie » (`offer`), or the
 * score sheet straight away (`canEnd`).
 *
 * A timed party stops first and is scored after (« Terminer la partie », then
 * the sheet). Three kinds go straight from playing to the books: a
 * cooperative game, whose outcome is one tap; a game scored manche by manche,
 * already added up; and a game that times nothing, with no turn to stop.
 */
function endingOf(
  game: PopulatedGame,
  at: Readonly<{
    preparing: boolean;
    stopped: boolean;
    timed: boolean;
    byHand: boolean;
    perRound: number;
    roundLimit: number | null;
    atFinalTurn: boolean;
  }>,
): { offer: StopOffer; canEnd: boolean } {
  const stopsFirst =
    at.timed && !at.byHand && game.boardgame.kind !== "cooperative";

  if (at.stopped) {
    return { offer: "hidden", canEnd: true };
  }

  if (at.preparing) {
    return { offer: "hidden", canEnd: false };
  }

  if (stopsFirst) {
    return {
      offer: stopOffer({
        turn: game.turn,
        seatCount: at.perRound,
        roundLimit: at.roundLimit,
        roundEnd: stopsAtRoundEnd(game.boardgame.scoring),
        turnCountVaries: game.boardgame.turnCountVaries,
      }),
      canEnd: false,
    };
  }

  return {
    offer: "hidden",
    canEnd: at.roundLimit === null || at.atFinalTurn,
  };
}

/** Who is up, by name — null in a round everybody plays at once. */
function upName(game: PopulatedGame): string | null {
  if (game.boardgame.turnMode === "simultaneous") {
    return null;
  }

  return (
    namedPlayers(game).find(p => p.id === game.currentPlayerId)?.name ?? null
  );
}

/** When the wait clock starts: tapping a player starts it, untapping clears it. */
function waitStart(id: PlayerId | null): number | null {
  return id === null ? null : Date.now();
}

/** How long the table has been waiting on the player it flagged, in seconds. */
/** Where the turn in progress stood when the table started counting. */
interface CountedClock {
  elapsedS: number;
  pauses: { count: number; durationS: number };
  waitedSeconds: number;
}

function waitedFor(blockedById: PlayerId | null, since: number | null): number {
  if (blockedById === null || since === null) {
    return 0;
  }

  return (Date.now() - since) / 1000;
}
