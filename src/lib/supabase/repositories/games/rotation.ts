import type { SupabaseClient } from "@supabase/supabase-js";
import type { GameId, NextPhase, StageAdvance } from "@/lib/domain";
import { activeSeat, generationOver } from "@/lib/game/generation";
import { scheduledPosition } from "@/lib/game/stage";
import type { Database } from "@/lib/supabase/database.types";
import type { GameRow } from "./mapping";

/*
 * Where a game moves to once a turn has ended, whichever way it turns: in laps,
 * on a calendar of manches, or in generations a player steps out of. The seat
 * arithmetic is pure and unit-tested; the reads around it are not.
 */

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
export type TurnState = Pick<
  GameRow,
  "round" | "turn" | "stage" | "phase" | "current_player_id"
>;

export type Seat = { player_id: string };

/**
 * The game's players, read in seat order — so a player's index *is* his seat,
 * which is the assumption every turn computation in this module rests on. Read
 * from the table rather than from whatever order a join happened to return.
 */
export async function orderedSeats(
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
export const NOBODY_PASSED: ReadonlySet<number> = new Set();

/**
 * Who sits at `seat`, or nobody when no seat is up. Defensive on the index too:
 * a seat out of range names nobody rather than throwing.
 */
export function seatPlayer(
  seats: readonly Seat[],
  seat: number | null,
): string | null {
  return seat === null ? null : (seats[seat]?.player_id ?? null);
}

/**
 * Where a lap-based game moves to: the rotation is pure arithmetic on the turn
 * counter (`@/lib/game/turn`), and the generation is left alone since the game
 * has none.
 */
export function lapTurn(
  game: Pick<TurnState, "stage">,
  seats: readonly Seat[],
  next: { turn: number; round: number; seatIndex: number },
  simultaneous: boolean,
): TurnRotation {
  return {
    turn: next.turn,
    round: next.round,
    stage: game.stage,
    // Simultaneous games have no current player.
    playerId: seatPlayer(seats, simultaneous ? null : next.seatIndex),
  };
}

/**
 * Where a game played on a calendar moves to (Wingspan's manches). The lap
 * rotation is the same arithmetic as any lap-based game — everyone plays once
 * per lap — but the stage that lap falls in is read off the game's own
 * calendar (the turns each manche lasts), and the first-player marker moves
 * one seat along at each new stage.
 */
export function scheduledTurn(
  seats: readonly Seat[],
  next: { turn: number; round: number },
  calendar: readonly number[],
  simultaneous: boolean,
): TurnRotation {
  const at = scheduledPosition(
    next.turn,
    simultaneous ? 1 : seats.length,
    calendar,
  );

  return {
    turn: next.turn,
    round: next.round,
    stage: at.stage,
    playerId: seatPlayer(seats, simultaneous ? null : at.seatIndex),
  };
}

/**
 * {@link scheduledTurn} on the calendar read from the database rather than
 * taken from the caller: it was settled at launch, and the screen that advances
 * the turn has no business saying how long a manche lasts.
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

  return scheduledTurn(
    seats,
    next,
    calendar.map(s => s.turns),
    simultaneous,
  );
}

/**
 * Whether everybody but the player up has already stepped out of the current
 * generation — their pass then ends a game played as one generation.
 */
export async function lastOneIn(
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

  const playerId = seatPlayer(seats, seat);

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
export async function bankPhase(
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
export async function nextState(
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
