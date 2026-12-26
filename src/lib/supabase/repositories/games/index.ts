import type { SupabaseClient } from "@supabase/supabase-js";
import { deviceId } from "@/lib/device-id";
import type {
  ExtensionId,
  ExtensionScenarioId,
  GameId,
  GameStage,
  GameStatus,
  NewFinishedGame,
  NewGame,
  NextPhase,
  PlayerId,
  StageAdvance,
  StageScore,
  TieBreakRecord,
  TurnMode,
} from "@/lib/domain";
import { requirePublicEnv } from "@/lib/env";
import { activeSeat, generationOver } from "@/lib/game/generation";
import { scheduledPosition } from "@/lib/game/stage";
import { advanceTurn as nextTurnState } from "@/lib/game/turn";
import {
  AlreadyClaimedError,
  AlreadyEndedError,
  ScoringLockedError,
  TurnMovedError,
} from "@/lib/repositories/errors";
import type {
  ClosingTurn,
  GameRepository,
  ScoringLock,
  Unsubscribe,
} from "@/lib/repositories/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createFreshReadings } from "@/lib/supabase/repositories/fresh-readings";
import { UNIQUE_VIOLATION } from "@/lib/supabase/repositories/pg-error-codes";
import { watchRow, watchTable } from "@/lib/supabase/repositories/watch-table";

import { type GameRow, toGame } from "./mapping";
import { gameQueries } from "./queries";

/** Where a game stands once the turn that just ended has been recorded. */
interface NextTurn {
  turn: number;
  round: number;
  stage: number;
  /** Unchanged unless the turns running out closed a phase; see `phaseOut`. */
  phase: number;
  playerId: string | null;
}

/** The same, bar the phase — which only a game played in phases ever moves. */
type TurnRotation = Omit<NextTurn, "phase">;

/** The turn state `advanceTurn` reads before rotating. */
type TurnState = Pick<
  GameRow,
  "round" | "turn" | "stage" | "phase" | "current_player_id"
>;

type Seat = { player_id: string };

/**
 * The game's players, read in seat order — so a player's index *is* his seat,
 * which is the assumption every turn computation in this file rests on. Read
 * from the table rather than from whatever order a join happened to return.
 */
async function orderedSeats(
  supabase: SupabaseClient<Database>,
  id: GameId,
): Promise<Seat[]> {
  const { data: seats, error } = await supabase
    .from("game_players")
    .select("player_id, seat_order")
    .eq("game_id", id)
    .order("seat_order", { ascending: true });
  /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
  if (error) {
    throw new Error(`Lecture des joueurs: ${error.message}`);
  }

  return seats;
}

/** The passed-seat set a freshly opened generation starts from. */
const NOBODY_PASSED: ReadonlySet<number> = new Set();

/** Everything the turn that just ended has to be written down with. */
interface FinishedTurn {
  elapsedSeconds: number;
  pauseCount: number;
  pauseDurationSeconds: number;
  overtimeSeconds: number;
  simultaneous: boolean;
  /** The game plays in stages, so the turn is stamped with the one it is in. */
  staged: boolean;
  /** Simultaneous games only: who the table was waiting on, if anybody. */
  blockedById: PlayerId | null;
  waitedS: number | null;
}

/**
 * Logs the turn that just ended. A simultaneous round is one shared turn owned
 * by nobody — naming instead the player the table waited on — where a sequential
 * turn belongs to whoever was up.
 */
async function recordTurn(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  turn: FinishedTurn,
): Promise<void> {
  /* c8 ignore next 3 -- a live sequential game always has a current player */
  if (!turn.simultaneous && !game.current_player_id) {
    return;
  }

  const { error } = await supabase.from("game_turns").insert({
    game_id: id,
    player_id: turn.simultaneous ? null : game.current_player_id,
    blocked_by_player_id: turn.simultaneous ? turn.blockedById : null,
    waited_s: turn.waitedS,
    round: game.round,
    turn_no: game.turn,
    // The stage this turn belongs to, for the per-stage stats.
    stage: turn.staged ? game.stage : null,
    duration_s: Math.max(0, Math.round(turn.elapsedSeconds)),
    pause_count: Math.max(0, Math.round(turn.pauseCount)),
    pause_duration_s: Math.max(0, Math.round(turn.pauseDurationSeconds)),
    overtime_s: Math.max(0, Math.round(turn.overtimeSeconds)),
  });

  // Another phone stepped the game back after this one read it.
  /* c8 ignore next 3 -- only a step back landing between two requests of the
     same « Tour suivant » reaches it; the trigger itself is tested directly */
  if (error?.code === "BMTRN") {
    throw new TurnMovedError();
  }

  /* c8 ignore next 3 -- defensive guard: insert errors surface via e2e */
  if (error) {
    throw new Error(`Enregistrement du tour: ${error.message}`);
  }
}

/**
 * The turn a party ends on, as `end_game` takes it: the same figures the
 * « Tour suivant » button records, rounded the same way.
 */
function closingRow(turn: ClosingTurn): Json {
  const simultaneous = turn.turnMode === "simultaneous";

  return {
    duration_s: Math.max(0, Math.round(turn.elapsedSeconds)),
    pause_count: Math.max(0, Math.round(turn.pauseCount)),
    pause_duration_s: Math.max(0, Math.round(turn.pauseDurationSeconds)),
    overtime_s: Math.max(0, Math.round(turn.overtimeSeconds)),
    simultaneous,
    staged: turn.staged,
    blocked_by_player_id: simultaneous ? turn.blockedById : null,
    waited_s: waitedOn(turn.turnMode, turn.blockedById, turn.waitedSeconds),
  };
}

/**
 * The seconds a simultaneous round waited on somebody. Nothing is recorded when
 * nobody was waited on, or when the turn was not a shared one.
 */
function waitedOn(
  turnMode: TurnMode | undefined,
  blockedById: PlayerId | null,
  waitedSeconds: number | undefined,
): number | null {
  return turnMode === "simultaneous" && blockedById !== null
    ? Math.max(0, Math.round(waitedSeconds ?? 0))
    : null;
}

/**
 * Where a lap-based game moves to: the rotation is pure arithmetic on the turn
 * counter (`@/lib/game/turn`), and the generation is left alone since the game
 * has none.
 */
function lapTurn(
  game: TurnState,
  seats: Seat[],
  next: { turn: number; round: number; seatIndex: number },
  simultaneous: boolean,
): TurnRotation {
  return {
    turn: next.turn,
    round: next.round,
    stage: game.stage,
    // Simultaneous games have no current player.
    /* c8 ignore next -- defensive `?.`/`?? null`; seat index is in range */
    playerId: simultaneous ? null : (seats[next.seatIndex]?.player_id ?? null),
  };
}

/**
 * Where a game played on a calendar moves to (Wingspan's manches). The lap
 * rotation is the same arithmetic as any lap-based game — everyone plays once
 * per lap — but the stage that lap falls in is read off the game's own
 * calendar, and the first-player marker moves one seat along at each new stage.
 *
 * The calendar is read from the database rather than taken from the caller: it
 * was settled at launch, and the screen that advances the turn has no business
 * saying how long a manche lasts.
 */
async function nextScheduledTurn(
  supabase: SupabaseClient<Database>,
  id: GameId,
  seats: Seat[],
  next: { turn: number; round: number },
  simultaneous: boolean,
): Promise<TurnRotation> {
  const { data: calendar, error } = await supabase
    .from("game_stages")
    .select("stage, turns")
    .eq("game_id", id)
    .order("stage", { ascending: true });
  /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
  if (error) {
    throw new Error(`Lecture des manches: ${error.message}`);
  }

  const at = scheduledPosition(
    next.turn,
    /* c8 ignore next -- no game on a calendar plays simultaneously today */
    simultaneous ? 1 : seats.length,
    calendar.map(s => s.turns),
  );

  return {
    turn: next.turn,
    round: next.round,
    stage: at.stage,
    /* c8 ignore next -- defensive `?.`/`?? null`; seat index is in range */
    playerId: simultaneous ? null : (seats[at.seatIndex]?.player_id ?? null),
  };
}

/**
 * Whether everybody but the player up has already stepped out of the current
 * generation — their pass then ends a game played as one generation.
 */
async function lastOneIn(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  seats: Seat[],
): Promise<boolean> {
  const { data: passes, error } = await supabase
    .from("game_stage_passes")
    .select("player_id")
    .eq("game_id", id)
    .eq("stage", game.stage);
  /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
  if (error) {
    throw new Error(`Lecture des passages: ${error.message}`);
  }

  const out = new Set(passes.map(p => p.player_id));

  return seats.every(
    s => s.player_id === game.current_player_id || out.has(s.player_id),
  );
}

/**
 * Records the pass the player who just played is making, when he is making one,
 * then reads back every seat that has stepped out of the current generation.
 *
 * Kept apart from {@link nextGenerationTurn} so the database round-trips and
 * their guards don't sit in the middle of the seat arithmetic that follows.
 */
async function passedSeatsOfStage(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  seats: Seat[],
  passing: boolean,
): Promise<Set<number>> {
  /* c8 ignore next -- a live sequential game always has a current player */
  if (passing && game.current_player_id) {
    const { error } = await supabase.from("game_stage_passes").insert({
      game_id: id,
      player_id: game.current_player_id,
      stage: game.stage,
    });
    /* c8 ignore next 3 -- defensive guard: insert errors surface via e2e */
    if (error) {
      throw new Error(`Enregistrement du passage: ${error.message}`);
    }
  }

  const { data: passes, error } = await supabase
    .from("game_stage_passes")
    .select("player_id")
    .eq("game_id", id)
    .eq("stage", game.stage);
  /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
  if (error) {
    throw new Error(`Lecture des passages: ${error.message}`);
  }

  // Seats are read in seat order, so a player's index *is* his seat.
  const passedIds = new Set(passes.map(p => p.player_id));

  return new Set(
    seats.flatMap((s, seat) => (passedIds.has(s.player_id) ? [seat] : [])),
  );
}

/**
 * Where a game played in generations moves to. Records the pass first, when the
 * player who just played is stepping out, then hands over to the next seat
 * still in — or, once that pass was the last one, opens the next generation on
 * its first-player marker with everybody back in.
 */
async function nextGenerationTurn(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  seats: Seat[],
  {
    passing,
    phaseOut,
    phaseKey,
    single,
  }: Pick<Rotation, "passing" | "phaseOut" | "phaseKey" | "single">,
): Promise<NextTurn> {
  const passedSeats = await passedSeatsOfStage(
    supabase,
    id,
    game,
    seats,
    passing,
  );
  const currentSeat = seats.findIndex(
    s => s.player_id === game.current_player_id,
  );

  // The generation ends the moment its last player passes: the table moves on
  // to the next one and everybody is back in.
  const over = generationOver(seats.length, passedSeats);
  // A game split into phases is not done with the generation just because
  // nobody has a turn left in it: Terraforming Mars still has its production to
  // resolve. The last pass then closes the *phase*, and the phase list is what
  // eventually rolls the generation over. Without phases, that last pass is the
  // end of the generation, exactly as it has always been.
  const paused = over && phaseOut && !phaseOut.stageEnds ? phaseOut : null;
  // A game played as one generation never opens a second one: its last pass
  // stops the game instead (see `advanceTurn`), so nobody is ever left up here.
  const rolls = over && paused === null && !single;
  const stage = rolls ? game.stage + 1 : game.stage;
  // A generation that rolls over is played from a clean slate: the seat is read
  // off the new stage rather than from whoever happened to end the last one, and
  // everybody is back in.
  const fromSeat = rolls ? null : currentSeat;
  const stillOut = rolls ? NOBODY_PASSED : passedSeats;
  // Nobody is up during a phase played all at once, so the marker is dropped
  // until the turns come back round.
  const seat = paused
    ? null
    : activeSeat(stage, seats.length, fromSeat, stillOut);

  // The turns running out *is* the end of the phase they were played in, and
  // the only moment it can be banked: no button closes a phase played in turns.
  await bankTurnPhase(
    supabase,
    id,
    game.stage,
    over && phaseOut !== undefined,
    phaseKey,
  );

  /* c8 ignore next -- defensive: a reopened generation always has a seat */
  const playerId = seat === null ? null : (seats[seat]?.player_id ?? null);

  return {
    turn: game.turn + 1,
    // Laps stop meaning anything once players start dropping out, so the round
    // follows the generation — it is what the turn timer and the score log read.
    // A game that is one generation has nothing to follow: each player's turns
    // are counted on their own, so the timer grows with that player's game.
    round: single ? await ownRound(supabase, id, playerId, stage) : stage,
    stage,
    phase: paused ? paused.index : game.phase,
    playerId,
  };
}

/**
 * The turn `playerId` is about to take, counted on their own turns only — what
 * a round is on a game played as one generation. The stage again when nobody is
 * up, which never happens: the last pass stops the game (see `advanceTurn`).
 */
async function ownRound(
  supabase: SupabaseClient<Database>,
  id: GameId,
  playerId: string | null,
  stage: number,
): Promise<number> {
  /* c8 ignore next 3 -- defensive: the last pass stops the game before this */
  if (playerId === null) {
    return stage;
  }

  const { count, error } = await supabase
    .from("game_turns")
    .select("id", { count: "exact", head: true })
    .eq("game_id", id)
    .eq("player_id", playerId);
  /* c8 ignore next 3 -- defensive guard: a healthy count doesn't error */
  if (error) {
    throw new Error(`Lecture des tours du joueur: ${error.message}`);
  }

  /* c8 ignore next -- a head count always comes back with its number */
  return (count ?? 0) + 1;
}

/**
 * Adds a phase's seconds to what that phase already holds for the stage.
 *
 * Accumulated rather than written once, because a table that closes « la
 * découverte » a shade too early and reopens it should end the generation with
 * one honest total instead of two half-truths.
 */
async function bankPhase(
  supabase: SupabaseClient<Database>,
  id: GameId,
  input: { stage: number; phaseKey: string; durationS: number },
): Promise<void> {
  const { data: banked, error } = await supabase
    .from("game_phases")
    .select("duration_s")
    .eq("game_id", id)
    .eq("stage", input.stage)
    .eq("phase_key", input.phaseKey)
    .maybeSingle();
  /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
  if (error) {
    throw new Error(`Lecture du temps de phase: ${error.message}`);
  }

  const { error: upsertError } = await supabase.from("game_phases").upsert({
    game_id: id,
    stage: input.stage,
    phase_key: input.phaseKey,
    duration_s:
      (banked?.duration_s ?? 0) + Math.max(0, Math.round(input.durationS)),
  });
  /* c8 ignore next 3 -- defensive guard: upsert errors surface via e2e */
  if (upsertError) {
    throw new Error(`Enregistrement du temps de phase: ${upsertError.message}`);
  }
}

/**
 * Banks the phase the turns were played in, the moment they run out.
 *
 * A phase played in turns has no « Phase terminée » to press — it ends when the
 * last player passes — so without this nothing would ever record it, and the
 * phase would be missing from every per-phase statistic while the simultaneous
 * ones sat right beside it.
 *
 * What is banked is the phase's **envelope**: the turns' own seconds plus the
 * pauses taken during them. A phase belongs to the table, and a table that
 * pauses is still in the phase — that is what makes this figure the same
 * measure as the stopwatch the other phases bank, and therefore stackable with
 * it. Summed from the turn log rather than counted on the screen: the turns are
 * already recorded one by one, and a sum nobody can dispute beats a counter a
 * reload would lose.
 *
 * ⚠️ Reads every turn of the stage, so it assumes a stage holds **one** phase
 * played in turns — true of every game the app runs. A second one would need
 * the turn to carry its phase.
 */
async function bankTurnPhase(
  supabase: SupabaseClient<Database>,
  id: GameId,
  stage: number,
  closes: boolean,
  phaseKey: string | undefined,
): Promise<void> {
  if (!closes || phaseKey === undefined) {
    return;
  }

  const { data: turns, error } = await supabase
    .from("game_turns")
    .select("duration_s, pause_duration_s")
    .eq("game_id", id)
    .eq("stage", stage);
  /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
  if (error) {
    throw new Error(`Lecture des tours de la phase: ${error.message}`);
  }

  const envelope = turns.reduce(
    (total, turn) => total + turn.duration_s + turn.pause_duration_s,
    0,
  );

  await bankPhase(supabase, id, { stage, phaseKey, durationS: envelope });
}

/** How the game rotates, and what the rotation needs to know. */
interface Rotation {
  /** How the boardgame's stages end; undefined for a game turning in laps. */
  advance: StageAdvance | undefined;
  simultaneous: boolean;
  /** The current player is stepping out (`pass` games only). */
  passing: boolean;
  /** A `pass` game played as one generation (see `StageSpec.single`). */
  single: boolean;
  /** Where the phases put a generation whose players have all passed. */
  phaseOut: NextPhase | undefined;
  /** The phase the turns belong to, banked when they run out; see below. */
  phaseKey: string | undefined;
  /** Where the plain lap arithmetic lands, which two of the three follow. */
  rotated: { turn: number; round: number; seatIndex: number };
}

/** Where the game stands after the turn that just ended, whichever way it turns. */
async function nextState(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  seats: Seat[],
  rotation: Rotation,
): Promise<NextTurn> {
  if (rotation.advance === "pass") {
    return nextGenerationTurn(supabase, id, game, seats, rotation);
  }

  // Only a generation running out of players ever closes a phase by itself, so
  // every other rotation leaves the game exactly where it stands in its stage.
  if (rotation.advance === "schedule") {
    const scheduled = await nextScheduledTurn(
      supabase,
      id,
      seats,
      rotation.rotated,
      rotation.simultaneous,
    );

    return { ...scheduled, phase: game.phase };
  }

  return {
    ...lapTurn(game, seats, rotation.rotated, rotation.simultaneous),
    phase: game.phase,
  };
}

/**
 * Supabase-backed `GameRepository`. The only place the Supabase SDK touches
 * games / participations / turn logs. Turn rotation itself is pure domain
 * logic (`@/lib/game/turn`); this adapter only persists its results.
 */
export function createGameRepository(
  supabase: SupabaseClient<Database>,
  device: string = deviceId(),
): GameRepository {
  const games = () => supabase.from("games");
  /** The session's token, for the release sent as the page goes away. */
  let exitToken: string | null = null;
  /**
   * The screens following who holds a score form, by party, told each time
   * this phone's own claim or release on it lands (see
   * {@link watchScoringLock}). A party's set stays once emptied: one per party
   * opened on this phone, which is a handful.
   */
  const lockWatchers = new Map<GameId, Set<() => void>>();

  /** This phone's own claim or release on `id` has landed. */
  function lockWritten(id: GameId) {
    for (const told of lockWatchers.get(id) ?? []) {
      told();
    }
  }

  /**
   * Writes each player's final total, and the detail behind it (`null` clears
   * one). The rows are independent — one per player — so they go out together.
   */
  async function writeScores(
    id: GameId,
    scores: ReadonlyArray<{
      playerId: PlayerId;
      score: number;
      breakdown?: Record<string, number> | null;
    }>,
  ): Promise<void> {
    const results = await Promise.all(
      scores.map(({ playerId, score, breakdown }) =>
        supabase
          .from("game_players")
          .update({
            score: Math.round(score),
            score_breakdown: (breakdown ?? null) as Json,
          })
          .eq("game_id", id)
          .eq("player_id", playerId),
      ),
    );
    const failed = results.find(result => result.error !== null)?.error;

    /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
    if (failed) {
      throw new Error(`Enregistrement des scores: ${failed.message}`);
    }
  }

  /**
   * Records a finished party through `end_game`, which writes the turn it ends
   * on, the scores and the winners, and closes it last — all in one
   * transaction.
   *
   * Counting the points is a table-wide moment and the screen is open on every
   * phone at once. Two things settle it: the score form is held by one phone
   * (see {@link claimScoring}), and a party is `ongoing` once, so the second
   * phone to close it finds it over. No write lands for the phone refused.
   *
   * The scores go in **before** the status, never after: a player's role may
   * write a game while it is played and not once it is over, so scores written
   * after the close reached no row for them — silently.
   */
  async function endGame(
    id: GameId,
    outcome: {
      winners: PlayerId[];
      scores: ReadonlyArray<{
        playerId: PlayerId;
        score: number;
        breakdown?: Record<string, number> | null;
      }>;
      tieBreak: TieBreakRecord | null;
      coopWon: boolean | null;
    },
    closingTurn: ClosingTurn | null | undefined,
  ): Promise<void> {
    const { error } = await supabase.rpc("end_game", {
      p_game: id,
      p_device: device,
      p_winners: outcome.winners,
      p_scores: outcome.scores.map(({ playerId, score, breakdown }) => ({
        player_id: playerId,
        score,
        breakdown: breakdown ?? null,
      })) as Json,
      p_tie_break: outcome.tieBreak as Json,
      ...(outcome.coopWon === null ? {} : { p_coop_won: outcome.coopWon }),
      ...(closingTurn ? { p_closing_turn: closingRow(closingTurn) } : {}),
    });

    if (error?.code === "BMEND") {
      throw new AlreadyEndedError();
    }

    if (error?.code === "BMLCK") {
      throw new ScoringLockedError();
    }

    if (error) {
      throw new Error(`Fin de la partie: ${error.message}`);
    }
  }

  /** Who holds the score form, read off the `games` row, from this phone's side. */
  function lockOf(row: {
    scoring_lock: string | null;
    scoring_locked_at: string | null;
  }): ScoringLock {
    // The hold and its time are set and cleared together.
    if (row.scoring_lock === null || row.scoring_locked_at === null) {
      return { holder: null, lockedAt: null };
    }

    return {
      holder: row.scoring_lock === device ? "me" : "other",
      lockedAt: new Date(row.scoring_locked_at),
    };
  }

  /**
   * The calendar of a game played in stages. Shared by the launch funnel and by
   * a game entered after the fact: both write the same rows, one from the tiles
   * laid on the table, the other from the tiles the table remembers.
   */
  async function insertStages(gameId: string, stages: readonly GameStage[]) {
    if (stages.length === 0) {
      return;
    }

    const { error } = await supabase.from("game_stages").insert(
      stages.map(stage => ({
        game_id: gameId,
        stage: stage.stage,
        goal_key: stage.goalKey,
        goal_params: stage.goalParams as Json,
        turns: stage.turns,
      })),
    );

    /* c8 ignore next 3 -- defensive guard: the calendar carries no FK the
       caller could get wrong, so a healthy insert doesn't error */
    if (error) {
      throw new Error(`Enregistrement des manches: ${error.message}`);
    }
  }

  /** What each player took from each stage's goal (entered at once, after the fact). */
  async function insertStageScores(
    gameId: string,
    scores: readonly StageScore[],
  ) {
    if (scores.length === 0) {
      return;
    }

    const { error } = await supabase.from("game_stage_scores").insert(
      scores.map(score => ({
        game_id: gameId,
        stage: score.stage,
        player_id: score.playerId,
        points: score.points,
        cleared: score.cleared ?? false,
        hedged: score.hedged ?? false,
      })),
    );
    if (error) {
      throw new Error(`Enregistrement des objectifs: ${error.message}`);
    }
  }

  /**
   * Writes what hangs off a game row just created, and takes the row back if
   * any of it is refused: a game the database turned down (a seat on the
   * wrong team, an unknown player…) must not linger as an empty card in the
   * history. The original error is what the caller hears — with a note when
   * the row could not be taken back either (no right to delete), so an empty
   * card left behind is never a silent one.
   */
  async function orDropGame<T>(gameId: string, write: () => Promise<T>) {
    try {
      return await write();
    } catch (error) {
      // Asked back, as a delete RLS refuses removes nothing without erring.
      const { data } = await games().delete().eq("id", gameId).select("id");
      if (data?.length) {
        throw error;
      }

      throw new Error(
        `${(error as Error).message} (la partie vide n'a pas pu être retirée)`,
        { cause: error },
      );
    }
  }

  /** The extensions a game was played with, and the scenario each was played on. */
  async function insertExtensions(
    gameId: string,
    extensionIds: readonly ExtensionId[],
    byExtension: Record<string, ExtensionScenarioId | undefined>,
  ) {
    if (extensionIds.length === 0) {
      return;
    }

    const { error } = await supabase.from("game_extensions").insert(
      extensionIds.map(extensionId => ({
        game_id: gameId,
        extension_id: extensionId,
        scenario_id: byExtension[extensionId] ?? null,
      })),
    );
    if (error) {
      throw new Error(`Ajout des extensions: ${error.message}`);
    }
  }

  return {
    ...gameQueries(supabase),

    async create(input: NewGame) {
      const { data: game, error } = await games()
        .insert({
          boardgame_id: input.boardgameId,
          config_id: input.configId,
          config_values: (input.configValues ?? null) as Json,
          current_player_id: input.playerIds[0] ?? null,
          round: 1,
          turn: 1,
          status: "ongoing",
          mode: input.teams ? "teams" : "classic",
          // Opens on its preparation: the table launches it from the play
          // screen. Left to the column's default, it would be launched now.
          play_started_at: null,
          // Only the next party of an evening names its session; left out, the
          // column's default opens a new one, which is what a party played on
          // its own is.
          ...(input.sessionId ? { session_id: input.sessionId } : {}),
        })
        .select("*")
        .single();
      if (error) {
        throw new Error(`Création de la partie: ${error.message}`);
      }

      const rows = input.playerIds.map((playerId, index) => ({
        game_id: game.id,
        player_id: playerId,
        seat_order: index,
        is_winner: false,
        // Seed live-scored games at the starting score so no player is ever left
        // unscored; final-scored / unscored games stay null (entered at the end).
        score: input.initialScore ?? null,
        // Written with the seats, in one insert: the database refuses a seat
        // whose team disagrees with the party's mode.
        team: input.teams?.[index] ?? null,
      }));
      await orDropGame(game.id, async () => {
        const { error: gpError } = await supabase
          .from("game_players")
          .insert(rows);
        if (gpError) {
          throw new Error(`Ajout des joueurs: ${gpError.message}`);
        }

        // The whole calendar is written at launch: its stages' lengths follow
        // from the four goal tiles, which are laid out before anybody plays.
        await insertStages(game.id, input.stages ?? []);
        await insertExtensions(
          game.id,
          input.extensionIds ?? [],
          input.scenarioByExtension ?? {},
        );
      });

      return toGame(game);
    },

    async createFinished(input: NewFinishedGame) {
      const { data: game, error } = await games()
        .insert({
          boardgame_id: input.boardgameId,
          config_id: null,
          config_values: null,
          current_player_id: null,
          round: 1,
          turn: 1,
          status: "ended",
          mode: input.teams ? "teams" : "classic",
          ended_at: input.endedAt,
          // Stamped on the evening it was played, not on the evening it was
          // typed in. Left to the column's `now()` default, a party recalled
          // from last spring opened in September and closed in March — a
          // negative duration, and a card filed under today: « Parties » prints
          // and filters on `started_at`, so the whole history piled onto the
          // day the table caught up on its data entry.
          //
          // Equal to the end rather than guessed backwards from it. The table
          // played it away from the app; how long it took is the one thing
          // nobody wrote down, and a plausible-looking span would be an
          // invention that every average would then take at face value.
          started_at: input.endedAt,
          // A shared victory entered after the fact has no rule trail, but the
          // score recap still needs to know the game ended on an ex æquo. A
          // team wins as one, though: its members are no tie to record.
          tie_break: (!input.teams && input.winnerIds.length > 1
            ? { tied: input.winnerIds, steps: [], shared: true }
            : null) as Json,
        })
        .select("*")
        .single();
      if (error) {
        throw new Error(`Création de la partie terminée: ${error.message}`);
      }

      const rows = input.players.map((p, index) => ({
        game_id: game.id,
        player_id: p.playerId,
        seat_order: p.seatOrder,
        is_winner: input.winnerIds.includes(p.playerId),
        score: p.score === null ? null : Math.round(p.score),
        score_breakdown: (p.breakdown ?? null) as Json,
        team: input.teams?.[index] ?? null,
      }));
      await orDropGame(game.id, async () => {
        const { error: gpError } = await supabase
          .from("game_players")
          .insert(rows);
        if (gpError) {
          throw new Error(`Ajout des joueurs: ${gpError.message}`);
        }

        // A game played away from the app leaves the same trail as one played
        // in it, when the table remembers that much: what it was played with,
        // and what each manche's goal paid.
        await insertExtensions(
          game.id,
          input.extensionIds ?? [],
          input.scenarioByExtension ?? {},
        );
        await insertStages(game.id, input.stages ?? []);
        await insertStageScores(game.id, input.stageScores ?? []);
      });

      return toGame(game);
    },

    async remove(id: GameId) {
      // Turns / players / scores / dice cascade from the games row's FKs.
      const { error } = await games().delete().eq("id", id);
      if (error) {
        throw new Error(`Suppression de la partie: ${error.message}`);
      }
    },

    async advanceTurn(
      id: GameId,
      elapsedSeconds: number,
      pauseCount: number,
      pauseDurationSeconds: number,
      overtimeSeconds: number,
      opts?: {
        turnMode?: TurnMode;
        blockedById?: PlayerId | null;
        waitedSeconds?: number;
        advance?: StageAdvance;
        passing?: boolean;
        single?: boolean;
        fromTurn?: number;
        phaseOut?: NextPhase;
        phaseKey?: string;
      },
    ) {
      const simultaneous = opts?.turnMode === "simultaneous";
      const advance = opts?.advance;
      const blockedById = opts?.blockedById ?? null;
      const waitedS = waitedOn(
        opts?.turnMode,
        blockedById,
        opts?.waitedSeconds,
      );

      const { data: game, error } = await games()
        .select("round, turn, stage, phase, current_player_id")
        .eq("id", id)
        .single();
      if (error) {
        throw new Error(`Lecture de la partie: ${error.message}`);
      }

      // A phone behind the game only means another phone played since: the
      // turn on is ended, as it always was. A game *behind* the phone was
      // stepped back by « Tour précédent », and the turn this phone shows is
      // no longer anybody's. Should the step back land between this read and
      // the turn's row, the row is refused all the same
      // (`enforce_turn_sequence`).
      if (opts?.fromTurn !== undefined && game.turn < opts.fromTurn) {
        throw new TurnMovedError();
      }

      const seats = await orderedSeats(supabase, id);

      // The last one in passing on a game played as one generation ends it.
      // The phone stops it itself; one that is behind the game passes instead,
      // and is stopped here the same way — the turn closing it, nobody passed
      // twice, and the party waiting for its points rather than for a player.
      if (
        opts?.single === true &&
        opts.passing === true &&
        (await lastOneIn(supabase, id, game, seats))
      ) {
        const { error: stopError } = await supabase.rpc("stop_game", {
          p_game: id,
          p_closing_turn: closingRow({
            elapsedSeconds,
            pauseCount,
            pauseDurationSeconds,
            overtimeSeconds,
            turnMode: opts.turnMode ?? "sequential",
            blockedById,
            waitedSeconds: opts.waitedSeconds ?? 0,
            staged: true,
          }),
        });

        // Stopped by another phone in the meantime: the turn has moved on.
        if (stopError?.code === "BMEND") {
          throw new TurnMovedError();
        }

        /* c8 ignore next 3 -- defensive guard: rpc errors surface via e2e */
        if (stopError) {
          throw new Error(`Fin de la partie: ${stopError.message}`);
        }

        return;
      }

      // A simultaneous round is one shared turn per round (no owner, optional
      // "waited on" player); a sequential turn is one per seat.
      const perRound = simultaneous ? 1 : seats.length;

      await recordTurn(supabase, id, game, {
        elapsedSeconds,
        pauseCount,
        pauseDurationSeconds,
        overtimeSeconds,
        simultaneous,
        staged: advance !== undefined,
        blockedById,
        waitedS,
      });

      const next = await nextState(supabase, id, game, seats, {
        advance,
        simultaneous,
        passing: opts?.passing === true,
        single: opts?.single === true,
        phaseOut: opts?.phaseOut,
        phaseKey: opts?.phaseKey,
        rotated: nextTurnState(game.turn, perRound),
      });

      const { data: moved, error: updateError } = await games()
        .update({
          turn: next.turn,
          round: next.round,
          stage: next.stage,
          phase: next.phase,
          current_player_id: next.playerId,
        })
        .eq("id", id)
        // Stopped by another phone since this turn's row went in: the party
        // stays on the turn it stopped on, which `stop_game` found recorded.
        .eq("status", "ongoing")
        .eq("turn", game.turn)
        .select("id");
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (updateError) {
        throw new Error(`Mise à jour du tour: ${updateError.message}`);
      }

      if (moved.length === 0) {
        throw new TurnMovedError();
      }
    },

    async launch(id: GameId) {
      // Only a game still setting up is launched: a second phone tapping at
      // the same time finds it already started and leaves its date alone.
      const { error } = await games()
        .update({ play_started_at: new Date().toISOString() })
        .eq("id", id)
        .is("play_started_at", null);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (error) {
        throw new Error(`Lancement de la partie: ${error.message}`);
      }
    },

    async stop(id, closingTurn) {
      const { error } = await supabase.rpc("stop_game", {
        p_game: id,
        ...(closingTurn ? { p_closing_turn: closingRow(closingTurn) } : {}),
      });

      if (error?.code === "BMEND") {
        throw new AlreadyEndedError();
      }

      if (error) {
        throw new Error(`Fin de la partie: ${error.message}`);
      }
    },

    async resume(id) {
      const { data, error } = await supabase.rpc("resume_game", {
        p_game: id,
        p_device: device,
      });

      if (error?.code === "BMEND") {
        throw new AlreadyEndedError(
          "Cette partie a déjà été reprise ou terminée.",
        );
      }

      if (error?.code === "BMLCK") {
        throw new ScoringLockedError(
          "Un autre joueur est en train de saisir les scores.",
        );
      }

      if (error) {
        throw new Error(`Reprise de la partie: ${error.message}`);
      }

      return data;
    },

    async undoTurn(id: GameId, fromTurn: number) {
      // One transaction on the locked game row (see `undo_turn`): the game
      // steps back, the turn's row goes, and a pass it made is lifted.
      const { data, error } = await supabase.rpc("undo_turn", {
        p_game: id,
        p_from_turn: fromTurn,
      });
      if (error) {
        throw new Error(`Retour au tour précédent: ${error.message}`);
      }

      return data;
    },

    async setScore(
      id: GameId,
      playerId: PlayerId,
      score: number,
      round: number,
    ) {
      const rounded = Math.round(score);
      const { error } = await supabase
        .from("game_players")
        .update({ score: rounded })
        .eq("game_id", id)
        .eq("player_id", playerId);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (error) {
        throw new Error(`Enregistrement du score: ${error.message}`);
      }

      // Append to the score history (for the evolution timeline), tagged with
      // the tour it happened in.
      const { error: eventError } = await supabase
        .from("score_events")
        .insert({ game_id: id, player_id: playerId, score: rounded, round });
      /* c8 ignore next 3 -- defensive guard: insert errors surface via e2e */
      if (eventError) {
        throw new Error(`Historique du score: ${eventError.message}`);
      }
    },

    async setStageScores(
      id: GameId,
      stage: number,
      points: Array<Omit<StageScore, "stage">>,
    ) {
      // Upserted on (game, stage, player): re-entering a manche's goal points
      // corrects what was typed instead of stacking a second row beside it.
      const { error } = await supabase.from("game_stage_scores").upsert(
        points.map(entry => ({
          game_id: id,
          stage,
          player_id: entry.playerId,
          points: Math.round(entry.points),
          cleared: entry.cleared ?? false,
          hedged: entry.hedged ?? false,
        })),
        { onConflict: "game_id,stage,player_id" },
      );
      /* c8 ignore next 3 -- defensive guard: upsert errors surface via e2e */
      if (error) {
        throw new Error(`Enregistrement de la manche: ${error.message}`);
      }
    },

    async setSeatOrder(id: GameId, playerIds: PlayerId[]) {
      // A database function rather than a series of updates: the seats are
      // unique per game, so any swap collides on the seat it moves into unless
      // the whole permutation lands in one transaction (see the migration).
      const { error } = await supabase.rpc("set_game_seat_order", {
        p_game: id,
        p_players: playerIds,
      });

      if (error) {
        throw new Error(`Ordre des joueurs: ${error.message}`);
      }
    },

    async advanceStage(id: GameId) {
      const { data: game, error } = await games()
        .select("round, turn, stage")
        .eq("id", id)
        .single();

      /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
      if (error) {
        throw new Error(`Lecture de la partie: ${error.message}`);
      }

      // The manche is this game's only unit, so the three counters move as one
      // — a « tour 1 » frozen behind a « manche 7 » would read as a bug in
      // every chart and every recap that goes looking for one of the others.
      const { error: updateError } = await games()
        .update({
          round: game.round + 1,
          turn: game.turn + 1,
          stage: game.stage + 1,
        })
        .eq("id", id);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (updateError) {
        throw new Error(`Passage à la manche suivante: ${updateError.message}`);
      }
    },

    async setPhaseLaps(
      id: GameId,
      stage: number,
      phaseKey: string,
      laps: number,
    ) {
      // Only the count: on a phase already banked, the time stays as it was.
      const { error } = await supabase.from("game_phases").upsert({
        game_id: id,
        stage,
        phase_key: phaseKey,
        laps: Math.max(0, Math.round(laps)),
      });
      /* c8 ignore next 3 -- defensive guard: upsert errors surface via e2e */
      if (error) {
        throw new Error(`Enregistrement des tours: ${error.message}`);
      }
    },

    async endPhase(id: GameId, input) {
      await bankPhase(supabase, id, input);

      if (!input.next.stageEnds) {
        const { error } = await games()
          .update({ phase: input.next.index })
          .eq("id", id);
        /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
        if (error) {
          throw new Error(`Passage à la phase suivante: ${error.message}`);
        }

        return;
      }

      // The last phase closing *is* the generation ending, so the counters move
      // here rather than on a turn — nobody played one. The turn number stays
      // put for the same reason: it counts turns, and none was taken.
      const { data: game, error } = await games()
        .select("stage")
        .eq("id", id)
        .single();
      /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
      if (error) {
        throw new Error(`Lecture de la partie: ${error.message}`);
      }

      const seats = await orderedSeats(supabase, id);

      // A fresh generation opens on its first-player marker with everybody in.
      const stage = game.stage + 1;
      const seat = activeSeat(stage, seats.length, null, NOBODY_PASSED);

      const { error: rollError } = await games()
        .update({
          stage,
          // Laps mean nothing in a game played in generations: the round is the
          // generation, which is what the timer and the score log read.
          round: stage,
          phase: input.next.index,
          /* c8 ignore next -- defensive: a fresh generation always has a seat */
          current_player_id:
            seat === null ? null : (seats[seat]?.player_id ?? null),
        })
        .eq("id", id);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (rollError) {
        throw new Error(`Ouverture de la génération: ${rollError.message}`);
      }
    },

    async addDiceRoll(id: GameId, value: number) {
      const { error } = await supabase
        .from("dice_rolls")
        .insert({ game_id: id, value });
      /* c8 ignore next 3 -- defensive guard: insert errors surface via e2e */
      if (error) {
        throw new Error(`Enregistrement du lancer: ${error.message}`);
      }
    },

    async claimMilestone(id: GameId, playerId: PlayerId, milestoneKey: string) {
      // The generation the claim is stamped with is the one the game is in
      // right now — read here rather than passed in, so a screen left open
      // across a generation change can't date a claim to the wrong one.
      const { data: game, error } = await games()
        .select("stage")
        .eq("id", id)
        .single();
      /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
      if (error) {
        throw new Error(`Lecture de la partie: ${error.message}`);
      }

      const { error: claimError } = await supabase
        .from("game_milestones")
        .insert({
          game_id: id,
          player_id: playerId,
          milestone_key: milestoneKey,
          stage: game.stage,
        });

      if (claimError) {
        // Somebody's tap landed first: the unique key on (game, milestone) is
        // what settles a race between two phones, not the screen.
        if (claimError.code === UNIQUE_VIOLATION) {
          throw new AlreadyClaimedError();
        }

        /* c8 ignore next 2 -- defensive guard: insert errors surface via e2e */
        throw new Error(`Attribution du jalon: ${claimError.message}`);
      }
    },

    async releaseMilestone(id: GameId, milestoneKey: string) {
      const { error } = await supabase
        .from("game_milestones")
        .delete()
        .eq("game_id", id)
        .eq("milestone_key", milestoneKey);
      /* c8 ignore next 3 -- defensive guard: delete errors surface via e2e */
      if (error) {
        throw new Error(`Retrait du jalon: ${error.message}`);
      }
    },

    async end(id: GameId, winnerIds, scores, tieBreak, closingTurn) {
      await endGame(
        id,
        {
          winners: winnerIds,
          scores: scores ?? [],
          tieBreak: tieBreak ?? null,
          coopWon: null,
        },
        closingTurn,
      );
    },

    async rescore(id: GameId, winnerIds: PlayerId[], scores, tieBreak) {
      await writeScores(id, scores);

      // The re-derived totals may change who won → reset every flag, then set.
      const { error: resetError } = await supabase
        .from("game_players")
        .update({ is_winner: false })
        .eq("game_id", id);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (resetError) {
        throw new Error(`Réinitialisation du gagnant: ${resetError.message}`);
      }

      const { error: winnerError } = await supabase
        .from("game_players")
        .update({ is_winner: true })
        .eq("game_id", id)
        .in("player_id", winnerIds);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (winnerError) {
        throw new Error(`Enregistrement du gagnant: ${winnerError.message}`);
      }

      const { error: tieError } = await games()
        .update({ tie_break: (tieBreak ?? null) as Json })
        .eq("id", id);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (tieError) {
        throw new Error(`Enregistrement du départage: ${tieError.message}`);
      }
    },

    async correctTime(id: GameId, correction) {
      const { error } = await supabase.rpc("correct_party_time", {
        p_game: id,
        p_turns: correction.turns as unknown as Json,
        p_phases: correction.phases as unknown as Json,
        p_dates: correction.dates as unknown as Json,
      });

      if (error) {
        throw new Error(`Correction du temps de la partie: ${error.message}`);
      }
    },

    async endCoop(id: GameId, won: boolean, closingTurn) {
      // Shared outcome: everyone wins together, or no one does.
      await endGame(
        id,
        { winners: [], scores: [], tieBreak: null, coopWon: won },
        closingTurn,
      );
    },

    async claimScoring(id, options) {
      // Kept for the request sent as the page goes away, which cannot wait on
      // the session to be read.
      const { data: session } = await supabase.auth.getSession();
      exitToken = session.session?.access_token ?? null;

      const { data, error } = await supabase.rpc("claim_scoring", {
        p_game: id,
        p_device: device,
        p_take_over: options?.takeOver ?? false,
      });
      /* c8 ignore next 3 -- defensive guard: a healthy rpc doesn't error */
      if (error) {
        throw new Error(`Comptage des points: ${error.message}`);
      }

      lockWritten(id);

      const row = data.at(0);

      if (row === undefined || row.status === "ended") {
        throw new AlreadyEndedError();
      }

      return lockOf({
        scoring_lock: row.holder,
        scoring_locked_at: row.locked_at,
      });
    },

    async releaseScoring(id) {
      const { error } = await supabase.rpc("release_scoring", {
        p_game: id,
        p_device: device,
      });
      /* c8 ignore next 3 -- defensive guard: a healthy rpc doesn't error */
      if (error) {
        throw new Error(`Comptage des points: ${error.message}`);
      }

      lockWritten(id);
    },

    /* c8 ignore start -- fires as the page unloads, exercised manually */
    releaseScoringOnExit(id) {
      if (exitToken === null) {
        return;
      }

      const { supabaseUrl, supabaseAnonKey } = requirePublicEnv();

      void fetch(`${supabaseUrl}/rest/v1/rpc/release_scoring`, {
        method: "POST",
        keepalive: true,
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${exitToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_game: id, p_device: device }),
      });
    },
    /* c8 ignore stop */

    /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
    watchLaunch(id, onLaunched) {
      let live = true;
      const launched = (row: { play_started_at: unknown } | null) => {
        if (live && row && row.play_started_at !== null) {
          onLaunched();
        }
      };

      const stop = watchRow(
        supabase,
        "games",
        id,
        row => launched(row as { play_started_at: unknown }),
        // A launch made while the channel was still joining is never told:
        // the row is read again once it has.
        () => {
          void games()
            .select("play_started_at")
            .eq("id", id)
            .single()
            .then(({ data }) => launched(data));
        },
      );

      return () => {
        live = false;
        stop();
      };
    },
    /* c8 ignore stop */

    /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
    watchStatus(id, onChange) {
      // A change only says that the row moved: the status it carries may be
      // long gone by the time it lands — a turn played before a stop can
      // arrive after the party is over. What is called back is the status
      // read now; the one carried only if that read fails, which beats
      // following nothing. The row is read once the channel has joined too:
      // a stop made while it was joining is never told.
      let live = true;

      const read = (carried?: GameStatus) => {
        void games()
          .select("status")
          .eq("id", id)
          .single()
          .then(({ data }) => {
            const status = (data?.status as GameStatus | undefined) ?? carried;

            if (live && status !== undefined) {
              onChange(status);
            }
          });
      };

      const stop = watchRow(
        supabase,
        "games",
        id,
        row => read(row.status as GameStatus),
        () => read(),
      );

      return () => {
        live = false;
        stop();
      };
    },
    /* c8 ignore stop */

    watchScoringLock(id, onChange) {
      // Who holds the form is always read off the row, never taken from a
      // change: a change may land long after the row moved again — the stop
      // that came just before this phone's claim arrives after the claim's
      // answer, and would hand the form back to nobody.
      //
      // So is a reading: one that set out before this phone's own claim or
      // release landed may predate it, and one older than a reading already
      // shown is behind it. Both are dropped; a fresh one goes out as this
      // phone's own write lands.
      let live = true;
      const readings = createFreshReadings();

      const read = () => {
        const fresh = readings.ask();

        void games()
          .select("scoring_lock, scoring_locked_at")
          .eq("id", id)
          .single()
          .then(({ data }) => {
            if (!live || !data || !fresh()) {
              return;
            }

            onChange(lockOf(data));
          });
      };

      const written = () => {
        readings.wrote();
        read();
      };
      const watchers = lockWatchers.get(id) ?? new Set<() => void>();

      // Who holds it now, for a phone opening the party mid-count — then on
      // every change from there on, and each time the channel (re)joins.
      lockWatchers.set(id, watchers);
      watchers.add(written);
      read();

      /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
      const stop = watchRow(supabase, "games", id, read, read);
      /* c8 ignore stop */

      return () => {
        live = false;
        watchers.delete(written);
        stop();
      };
    },

    /* c8 ignore next 3 -- Realtime channel glue, exercised via e2e/manual */
    subscribe(onChange: () => void): Unsubscribe {
      return watchTable(supabase, "games", onChange);
    },
  };
}
