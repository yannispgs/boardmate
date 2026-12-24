"use client";

import { useRef, useState } from "react";
import type { PlayerId, PopulatedGame, TieBreakRecord } from "@/lib/domain";
import {
  categoryOutcome,
  climbInTeams,
  type EndOutcome,
  type FinalScores,
  inTeams,
  pairOutcome,
  teamResult,
  totalOutcome,
} from "@/lib/game/end-outcome";
import { scoreDirectionOf } from "@/lib/game/scoring";
import { wholeTeams } from "@/lib/game/team-mode";
import { getGameRepository } from "@/lib/repositories";
import {
  AlreadyEndedError,
  ScoringLockedError,
} from "@/lib/repositories/errors";
import type { ClosingTurn } from "@/lib/repositories/types";
import type { EndOutcomeRequest } from "./stage-tallies";
import type { PlayGame } from "./use-play-game";
import { type ScoringLockState, useScoringLock } from "./use-scoring-lock";

const END_FAILED = "Impossible de terminer la partie.";

/** The other phone took the form back, or the server's clock is not there yet. */
const TAKE_OVER_REFUSED =
  "Impossible de reprendre la main pour l'instant. Réessaie dans une minute.";

/**
 * How an end-of-game write went. « Already ended » is deliberately not a
 * failure: nothing was written because there was nothing left to write, and
 * the table has no reason to try again.
 */
type EndWrite = "done" | "failed" | "already-ended";

/** Where the end-of-game sequence stands: still playing, revealing, or reading
 * the score sheet the reveal led to. */
export type EndPhase = "play" | "reveal" | "table";

export interface EndFlowState {
  phase: EndPhase;
  outcome: EndOutcome | null;
  /** Whether the end-of-game score form (or winner pick) is on screen — it
   * takes the timer's place while it is. */
  entryOpen: boolean;
  /**
   * Opens the form and asks for it, or closes it and gives it back. It opens
   * straight away either way: a phone that lost the race finds out on the form
   * itself, whose « Terminer » stays greyed out.
   */
  setEntryOpen: (open: boolean) => void;
  /** Which phone at the table is counting the points. */
  scoring: ScoringLockState;
  /** Takes the form from a phone that has held it ten minutes, and opens it. */
  takeOverScoring: () => Promise<void>;
  /**
   * Opened once leaders come out level — from the reveal when there is one, and
   * from the score form itself when the table typed the totals.
   */
  tieOpen: boolean;
  setTieOpen: (open: boolean) => void;
  endByHand: (winnerIds: PlayerId[]) => Promise<void>;
  endWithLiveScores: (
    winnerIds: PlayerId[],
    scores: FinalScores,
    tieBreak: TieBreakRecord | null,
  ) => Promise<void>;
  endCoop: (won: boolean) => Promise<void>;
  finishCategories: (
    values: Record<string, Record<string, number>>,
  ) => Promise<void>;
  finishPairs: (piles: Record<string, number>) => Promise<void>;
  /**
   * Ends a game on totals the **app** added up (Odin's manches), which the table
   * has not seen ranked: those go through the reveal.
   */
  finishTotals: (
    scores: Array<{ playerId: PlayerId; score: number }>,
    override: PlayerId | null,
  ) => Promise<void>;
  /**
   * Ends a game on totals the **table** typed. It read them off the sheet before
   * the app did, so climbing the standings place by place would reveal nothing:
   * the game is recorded straight away.
   */
  /**
   * Ends a game counted manche by manche on what its manches add up to — the
   * summed totals (Odin), or the climb (Phase 10). See `stageTally`.
   */
  finishTally: (request: EndOutcomeRequest) => Promise<void>;
  finishTypedTotals: (
    scores: Array<{ playerId: PlayerId; score: number }>,
    override: PlayerId | null,
  ) => Promise<void>;
  settleTie: (
    winnerIds: PlayerId[],
    record: TieBreakRecord | null,
  ) => Promise<void>;
  leaveReveal: () => Promise<void>;
  /** Leaves the score sheet the reveal handed over to, for the recap. */
  leaveSheet: () => Promise<void>;
}

/**
 * Everything that happens once the table stops playing: counting the points on
 * whichever sheet the game uses, revealing the standings, settling a tie, and
 * recording the finished game.
 */
export function useEndFlow(
  game: PopulatedGame,
  play: PlayGame,
  closingTurn: () => ClosingTurn | null,
): EndFlowState {
  const repo = getGameRepository();
  const scoring = useScoringLock(game.id);
  const [phase, setPhase] = useState<EndPhase>("play");
  const [outcome, setOutcome] = useState<EndOutcome | null>(null);
  const [entryOpen, setEntryOpen] = useState(false);
  const [tieOpen, setTieOpen] = useState(false);
  // Recording the party is terminal, but the screen it is asked from does not
  // leave the moment it lands: the recap only appears once the reloaded game
  // says the party is over, and until then the button is still under the
  // table's thumb. A second press recorded the same party again. `busy` cannot
  // catch it: the first press is long over.
  const recorded = useRef(false);
  const teams = game.mode === "teams";

  /**
   * The outcome as this party is played: in teams, the members' points summed
   * and the whole best team crowned — level teams all of them, so a team party
   * never stops on a tie-break. `direction` is the one the outcome was ranked
   * by: a sheet or a ring of piles is always read highest-first.
   */
  function asPlayed(
    ended: EndOutcome,
    direction: "highest" | "lowest" = "highest",
  ): EndOutcome {
    return teams ? inTeams(ended, game.players, direction) : ended;
  }

  /** The direction a game scored on totals is read in. */
  const totalsDirection = scoreDirectionOf(game.boardgame.scoring ?? null);

  /** A climb as this party is played: its crowned climbers rank it, not points. */
  function climbAsPlayed(climbed: EndOutcome): EndOutcome {
    return teams
      ? climbInTeams(climbed, game.players, totalsDirection)
      : climbed;
  }

  /**
   * Runs one end-of-game write and says which of the three things happened.
   *
   * The whole table has this screen open while the points are counted, and
   * only the first count through is recorded — so a write can come back
   * refused without anything being wrong. That is not a failure to retry: the
   * party is over, somebody else added it up, and all this screen can do is
   * drop what it was in the middle of and show what the table already decided.
   */
  async function recordEnd(mutate: () => Promise<void>): Promise<EndWrite> {
    let taken = false;
    let lockedOut: ScoringLockedError | null = null;

    const done = await play.run(END_FAILED, async () => {
      try {
        await mutate();
      } catch (cause) {
        // Another phone holds the form: nothing was written, and the table
        // is told why rather than handed the generic failure.
        if (cause instanceof ScoringLockedError) {
          lockedOut = cause;

          return;
        }

        if (!(cause instanceof AlreadyEndedError)) {
          throw cause;
        }

        taken = true;

        // Whatever the sequence had opened no longer applies to a party that
        // is already recorded, so it all closes and the reloaded game takes
        // over. The reason goes on **after** the reload, which clears the
        // message on its way in.
        setEntryOpen(false);
        setTieOpen(false);
        setPhase("play");
        await play.reload();
        play.setError(cause.message);
      }
    });

    if (taken) {
      return "already-ended";
    }

    if (lockedOut !== null) {
      play.setError((lockedOut as ScoringLockedError).message);

      return "failed";
    }

    return done ? "done" : "failed";
  }

  /**
   * Hands the screen over to the finished party's own recap. The party is
   * already in the books by the time anything calls this, so there is nothing
   * to write: reloading it is enough for the play screen to give way.
   */
  async function toRecap() {
    setPhase("play");
    await play.reload();
  }

  /**
   * Records the finished party, once and once only. Only a real failure
   * re-opens the latch: nothing was written, and the table has to be able to
   * try again. A party recorded elsewhere leaves it shut — pressing again
   * would just refuse again.
   */
  async function recordOnce(mutate: () => Promise<void>): Promise<void> {
    if (recorded.current) {
      return;
    }

    recorded.current = true;

    if ((await recordEnd(mutate)) === "failed") {
      recorded.current = false;
    }
  }

  /**
   * The tie-break a finished game is written with: none in teams, whatever
   * the ending — a team wins whole, so its members are no ex æquo, and level
   * teams all win without any rule to apply.
   */
  const recordedTie = (tieBreak: TieBreakRecord | null) =>
    teams ? null : tieBreak;

  /** Records the finished game; false when the screen must not move on. */
  async function persist(
    ended: EndOutcome,
    tieBreak: TieBreakRecord | null,
  ): Promise<boolean> {
    const written = await recordEnd(() =>
      repo.end(
        game.id,
        ended.winners,
        ended.scores,
        recordedTie(tieBreak),
        closingTurn(),
      ),
    );

    return written === "done";
  }

  /**
   * Hands a finished scored game over to the reveal, which climbs the standings
   * from the last place to the first. A lone leader is recorded up front; level
   * leaders leave `winners` empty so nothing is written — and nothing shown —
   * until the reveal reaches their place and the table settles it there.
   */
  async function reveal(ended: EndOutcome) {
    if (ended.winners.length > 0 && !(await persist(ended, null))) {
      return;
    }

    setEntryOpen(false);
    setOutcome(ended);
    setPhase("reveal");
  }

  async function end(
    winnerIds: PlayerId[],
    scores: FinalScores | undefined,
    tieBreak: TieBreakRecord | null,
  ) {
    await recordOnce(async () => {
      await repo.end(
        game.id,
        winnerIds,
        scores,
        recordedTie(tieBreak),
        closingTurn(),
      );
      await play.reload();
    });
  }

  /** Records a game the table itself added up, and hands over to the recap. */
  async function endTyped(ended: EndOutcome, tieBreak: TieBreakRecord | null) {
    await recordOnce(async () => {
      await repo.end(
        game.id,
        ended.winners,
        ended.scores,
        recordedTie(tieBreak),
        closingTurn(),
      );
      await play.reload();
    });
  }

  /** Opens the form and asks for it; closing it gives it back. */
  function toggleEntry(open: boolean) {
    setEntryOpen(open);

    void play.report(END_FAILED, () =>
      open ? scoring.claim().then(() => undefined) : scoring.release(),
    );
  }

  return {
    phase,
    outcome,
    entryOpen,
    setEntryOpen: toggleEntry,
    scoring,

    takeOverScoring: async () => {
      await play.report(END_FAILED, async () => {
        if (await scoring.claim({ takeOver: true })) {
          setEntryOpen(true);
        } else {
          play.setError(TAKE_OVER_REFUSED);
        }
      });
    },
    tieOpen,
    setTieOpen,

    // In teams a team wins whole — picking from every team is a shared win —
    // and several names is a team, not a tie-break to record.
    endByHand: winnerIds =>
      teams
        ? end(wholeTeams(winnerIds, game.players), undefined, null)
        : end(winnerIds, undefined, handPicked(winnerIds)),

    // In teams the live totals crown the best team, whoever reached the
    // target: the same rule as every other team ending, no tie-break.
    endWithLiveScores: (winnerIds, scores, tieBreak) =>
      teams
        ? end(
            teamResult(scores, game.players, LIVE_DIRECTION)?.winners ??
              winnerIds,
            scores,
            null,
          )
        : end(winnerIds, scores, tieBreak),

    // Cooperative games end on a shared outcome (all win, or none).
    endCoop: async won => {
      await recordOnce(async () => {
        await repo.endCoop(game.id, won, closingTurn());
        await play.reload();
      });
    },

    finishCategories: async values => {
      const sheet = game.boardgame.scoring?.sheet;

      if (!sheet) {
        return;
      }

      await reveal(asPlayed(categoryOutcome(sheet, values, seats(game))));
    },

    finishPairs: piles => reveal(asPlayed(pairOutcome(seats(game), piles))),

    finishTotals: (scores, override) =>
      reveal(
        asPlayed(
          totalOutcome(
            scores,
            game.boardgame.scoring?.winCondition ?? null,
            override,
          ),
          totalsDirection,
        ),
      ),

    finishTally: request =>
      reveal(
        request.kind === "totals"
          ? asPlayed(
              totalOutcome(
                request.scores,
                game.boardgame.scoring?.winCondition ?? null,
                null,
              ),
              totalsDirection,
            )
          : climbAsPlayed(request.outcome),
      ),

    finishTypedTotals: async (scores, override) => {
      const ended = asPlayed(
        totalOutcome(
          scores,
          game.boardgame.scoring?.winCondition ?? null,
          override,
        ),
        totalsDirection,
      );

      // Leaders came out level: nothing can be recorded before the table
      // settles them, and with no reveal the prompt opens over the form.
      if (ended.winners.length === 0) {
        setOutcome(ended);
        setTieOpen(true);

        return;
      }

      await endTyped(ended, null);
    },

    /** Records the game once the tie-break has named the winners. */
    settleTie: async (winnerIds, record) => {
      if (outcome === null) {
        return;
      }

      const settled = { ...outcome, winners: winnerIds };

      // Asked from the score form (no reveal): the game is recorded and the
      // screen moves on, exactly as a lone leader would have.
      if (phase === "play") {
        setTieOpen(false);
        await endTyped(settled, record);

        return;
      }

      if (await persist(settled, record)) {
        setTieOpen(false);
        setOutcome(settled);
      }
    },

    /** Leaves the reveal: the score sheet for a sheet-scored game, the recap
     * (through a reload) for the rest. */
    leaveReveal: async () => {
      if (hasSheet(outcome)) {
        setPhase("table");

        return;
      }

      await toRecap();
    },

    /**
     * Leaves the score sheet. It used to be the end of the road — the only way
     * out was the games list — so a game scored on a sheet never reached the
     * screen every other game ends on. It hands over to it instead, and the
     * sheet stays a tap away from there.
     */
    leaveSheet: toRecap,
  };
}

/**
 * The way live totals are read: the race is won on the most points, as the
 * target-reached prompt reads them (`LiveScoreSection`).
 */
export const LIVE_DIRECTION = "highest";

function seats(game: PopulatedGame): PlayerId[] {
  return game.players.map(p => p.playerId);
}

/** Whether the reveal is followed by a score sheet to read. */
function hasSheet(outcome: EndOutcome | null): boolean {
  return Boolean(outcome?.values ?? outcome?.piles);
}

/**
 * The record left by a winner named by hand: several names is a shared victory
 * the table decided on, with no score to explain it.
 */
function handPicked(winnerIds: PlayerId[]): TieBreakRecord | null {
  return winnerIds.length > 1
    ? { tied: winnerIds, steps: [], shared: true }
    : null;
}
