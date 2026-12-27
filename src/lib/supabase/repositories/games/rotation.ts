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

/** Where a game goes once the turn being ended is recorded. */
interface NextTurn {
  turn: number;
  round: number;
  stage: number;
  /** Unchanged unless the turns running out closed a phase; see `phaseOut`. */
  phase: number;
  playerId: string | null;
  /** The phase the turns running out closed, to be banked with this turn. */
  closedPhase: string | null;
}

/** The same, bar the phases — which only a game played in phases ever moves. */
type TurnRotation = Omit<NextTurn, "phase" | "closedPhase">;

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

/** Who has stepped out of the stage the game is in, as recorded so far. */
async function passedPlayers(
  supabase: SupabaseClient<Database>,
  id: GameId,
  stage: number,
): Promise<string[]> {
  const { data: passes, error } = await supabase
    .from("game_stage_passes")
    .select("player_id")
    .eq("game_id", id)
    .eq("stage", stage);
  /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
  if (error) {
    throw new Error(`Lecture des passages: ${error.message}`);
  }

  return passes.map(p => p.player_id);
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
  const out = new Set(await passedPlayers(supabase, id, game.stage));

  return seats.every(
    s => s.player_id === game.current_player_id || out.has(s.player_id),
  );
}

/**
 * Where a game played in generations moves to: over to the next seat still in
 * — or, once the pass being made is the last one, to the next generation, on
 * its first-player marker with everybody back in.
 *
 * `passed` is who had stepped out before this turn; the pass the turn itself
 * makes is not recorded yet and is counted here. The round is the generation's;
 * a game played as one numbers its rounds otherwise (see {@link nextState}).
 */
export function generationTurn(
  game: TurnState,
  seats: readonly Seat[],
  passed: readonly string[],
  {
    passing,
    phaseOut,
    phaseKey,
    single,
  }: Pick<Rotation, "passing" | "phaseOut" | "phaseKey" | "single">,
): NextTurn {
  const out = new Set<string | null>(passed);

  if (passing) {
    out.add(game.current_player_id);
  }

  // Seats are read in seat order, so a player's index *is* his seat.
  const passedSeats = new Set(
    seats.flatMap((s, seat) => (out.has(s.player_id) ? [seat] : [])),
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
  // With nobody up they had run out already, and the phase was banked then.
  const closes =
    over && phaseOut !== undefined && game.current_player_id !== null;

  return {
    turn: game.turn + 1,
    // Laps stop meaning anything once players start dropping out, so the round
    // follows the generation — it is what the turn timer and the score log read.
    round: stage,
    stage,
    phase: paused ? paused.index : game.phase,
    playerId: seatPlayer(seats, seat),
    closedPhase: closes ? (phaseKey ?? null) : null,
  };
}

/**
 * The turn `playerId` is about to take, counted on their own turns only — what
 * a round is on a game played as one generation, so that the timer grows with
 * each player's own game. The stage again when nobody is up, which never
 * happens: the last pass stops the game (see `advanceTurn`).
 *
 * Counted behind the turn being ended, which is not recorded yet: when the
 * player up plays again — the last one in — it makes one more of theirs.
 */
async function ownRound(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  { playerId, stage }: Pick<NextTurn, "playerId" | "stage">,
): Promise<number> {
  /* c8 ignore next 3 -- defensive: the last pass stops the game before this */
  if (playerId === null) {
    return stage;
  }

  const { count, error } = await supabase
    .from("game_turns")
    .select("id", { count: "exact", head: true })
    .eq("game_id", id)
    .eq("player_id", playerId)
    .lt("turn_no", game.turn);
  /* c8 ignore next 3 -- defensive guard: a healthy count doesn't error */
  if (error) {
    throw new Error(`Lecture des tours du joueur: ${error.message}`);
  }

  const ending = playerId === game.current_player_id ? 1 : 0;

  /* c8 ignore next -- a head count always comes back with its number */
  return (count ?? 0) + ending + 1;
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
  /**
   * The phase the turns belong to, banked when they run out: a phase played in
   * turns has no « Phase terminée » to press, and would otherwise be missing
   * from every per-phase statistic. `advance_turn` banks its **envelope** — the
   * turns' own seconds plus the pauses taken during them, since a table that
   * pauses is still in the phase — which makes it the same measure as the
   * stopwatch the other phases bank.
   *
   * ⚠️ It sums every turn of the stage, so a stage is assumed to hold **one**
   * phase played in turns — true of every game the app runs. A second one would
   * need the turn to carry its phase.
   */
  phaseKey: string | undefined;
  /** Where the plain lap arithmetic lands, which two of the three follow. */
  rotated: { turn: number; round: number; seatIndex: number };
}

/**
 * Where the game goes after the turn being ended, whichever way it turns. Reads
 * only, and before anything is written: the turn, its pass and this step are
 * recorded together (see `advance_turn`).
 */
export async function nextState(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  seats: Seat[],
  rotation: Rotation,
): Promise<NextTurn> {
  if (rotation.advance === "pass") {
    const passed = await passedPlayers(supabase, id, game.stage);
    const next = generationTurn(game, seats, passed, rotation);

    return rotation.single
      ? { ...next, round: await ownRound(supabase, id, game, next) }
      : next;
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

    return { ...scheduled, phase: game.phase, closedPhase: null };
  }

  return {
    ...lapTurn(game, seats, rotation.rotated, rotation.simultaneous),
    phase: game.phase,
    closedPhase: null,
  };
}
