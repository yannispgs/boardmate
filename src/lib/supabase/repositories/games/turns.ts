import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  GameId,
  NextPhase,
  PlayerId,
  StageAdvance,
  TurnMode,
} from "@/lib/domain";
import { activeSeat } from "@/lib/game/generation";
import { advanceTurn as nextTurnState } from "@/lib/game/turn";
import { AlreadyClaimedError, TurnMovedError } from "@/lib/repositories/errors";
import type {
  ClosingTurn,
  DiceTap,
  GameRepository,
  ShownTurn,
} from "@/lib/repositories/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import { UNIQUE_VIOLATION } from "@/lib/supabase/repositories/pg-error-codes";
import {
  lastOneIn,
  NOBODY_PASSED,
  nextState,
  orderedSeats,
  seatPlayer,
  type TurnState,
} from "./rotation";

/** The game was not, or no longer, where the phone or the read had it. */
export const TURN_MOVED = "BMTRN";

/** Where the game stands, as the database compares it (see `lock_game_at`). */
function turnRow(game: Omit<TurnState, "round">): Json {
  return {
    turn: game.turn,
    stage: game.stage,
    phase: game.phase,
    player_id: game.current_player_id,
  };
}

/** The same, from what a phone shows. */
export function shownRow(shown: ShownTurn): Json {
  return turnRow({ ...shown, current_player_id: shown.playerId });
}

/**
 * Where closing a phase leaves the game. The last phase closing *is* the
 * generation ending, so the counters move here rather than on a turn — nobody
 * played one, and the turn number stays put for the same reason.
 */
async function afterPhase(
  supabase: SupabaseClient<Database>,
  id: GameId,
  game: TurnState,
  next: NextPhase,
): Promise<Json> {
  if (!next.stageEnds) {
    return {
      round: game.round,
      stage: game.stage,
      phase: next.index,
      player_id: game.current_player_id,
    };
  }

  const seats = await orderedSeats(supabase, id);
  // A fresh generation opens on its first-player marker with everybody in.
  const stage = game.stage + 1;
  const seat = activeSeat(stage, seats.length, null, NOBODY_PASSED);

  return {
    // Laps mean nothing in a game played in generations: the round is the
    // generation, which is what the timer and the score log read.
    round: stage,
    stage,
    phase: next.index,
    player_id: seatPlayer(seats, seat),
  };
}

/**
 * A turn as the database takes it, whichever way it ends: « Tour suivant »
 * (`advance_turn`) or the party with it (`stop_game`, `end_game`). A
 * simultaneous round is one shared turn owned by nobody — naming instead the
 * player the table waited on — where a sequential turn belongs to whoever was
 * up; the database reads who that was off the game itself.
 */
export function closingRow(turn: ClosingTurn): Json {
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
  turnMode: TurnMode,
  blockedById: PlayerId | null,
  waitedSeconds: number,
): number | null {
  return turnMode === "simultaneous" && blockedById !== null
    ? Math.max(0, Math.round(waitedSeconds))
    : null;
}

/**
 * Whether the game stands where the phone shows it. A phone that is behind
 * would end somebody else's turn, or the same one twice when the answer to its
 * first press was lost; a phone ahead shows a turn « Tour précédent » undid.
 */
function stillShown(
  game: TurnState,
  shown: Omit<ShownTurn, "playerId"> & Partial<ShownTurn>,
): boolean {
  return (
    game.turn === shown.turn &&
    game.stage === shown.stage &&
    game.phase === shown.phase &&
    (shown.playerId === undefined || game.current_player_id === shown.playerId)
  );
}

/**
 * The party while it is played: turns forward and back, the seats, the manches
 * and phases, the dice and the milestones. Where a turn lands is worked out in
 * `./rotation`; this records it.
 */
export function gameTurns(
  supabase: SupabaseClient<Database>,
): Pick<
  GameRepository,
  | "advanceTurn"
  | "undoTurn"
  | "setSeatOrder"
  | "advanceStage"
  | "setPhaseLaps"
  | "endPhase"
  | "addDiceRoll"
  | "claimMilestone"
  | "releaseMilestone"
  | "setMilestonePoints"
  | "drawMilestone"
  | "setPlayerSeason"
> {
  const games = () => supabase.from("games");

  async function readTurn(id: GameId): Promise<TurnState> {
    const { data, error } = await games()
      .select("round, turn, stage, phase, current_player_id")
      .eq("id", id)
      .single();
    if (error) {
      throw new Error(`Lecture de la partie: ${error.message}`);
    }

    return data;
  }

  return {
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
        shown?: ShownTurn;
        phaseOut?: NextPhase;
        phaseKey?: string;
        opensSeason?: number;
      },
    ) {
      const turnMode = opts?.turnMode ?? "sequential";
      const simultaneous = turnMode === "simultaneous";
      const advance = opts?.advance;
      const passing = opts?.passing === true;
      const single = opts?.single === true;
      const endedTurn = closingRow({
        elapsedSeconds,
        pauseCount,
        pauseDurationSeconds,
        overtimeSeconds,
        turnMode,
        blockedById: opts?.blockedById ?? null,
        waitedSeconds: opts?.waitedSeconds ?? 0,
        // The turn is stamped with its stage, for the per-stage stats.
        staged: advance !== undefined,
      });

      const game = await readTurn(id);

      // Should anything move the game between this read and the write below,
      // `advance_turn` refuses it all the same.
      if (opts?.shown !== undefined && !stillShown(game, opts.shown)) {
        throw new TurnMovedError();
      }

      const seats = await orderedSeats(supabase, id);

      // The last one in passing on a game played as one generation ends it.
      // The phone stops it itself; one that is behind the game passes instead,
      // and is stopped here the same way — the turn closing it, nobody passed
      // twice, and the party waiting for its points rather than for a player.
      if (single && passing && (await lastOneIn(supabase, id, game, seats))) {
        const { error: stopError } = await supabase.rpc("stop_game", {
          p_game: id,
          p_closing_turn: endedTurn,
          p_from: turnRow(game),
        });

        // Stopped or played by another phone since the read.
        if (stopError?.code === "BMEND" || stopError?.code === TURN_MOVED) {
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

      const next = await nextState(supabase, id, game, seats, {
        advance,
        simultaneous,
        passing,
        single,
        phaseOut: opts?.phaseOut,
        phaseKey: opts?.phaseKey,
        rotated: nextTurnState(game.turn, perRound),
      });

      // One transaction on the locked game row (see `advance_turn`): the turn,
      // the pass it makes, the phase it closes and the game's step go in
      // together, or not at all.
      const { error: moveError } = await supabase.rpc("advance_turn", {
        p_game: id,
        p_from: turnRow(game),
        p_turn: endedTurn,
        p_next: {
          turn: next.turn,
          round: next.round,
          stage: next.stage,
          phase: next.phase,
          player_id: next.playerId,
        },
        // Nobody up has no pass to make.
        p_passing:
          advance === "pass" && passing && game.current_player_id !== null,
        ...(next.closedPhase === null ? {} : { p_phase_key: next.closedPhase }),
        ...(opts?.opensSeason === undefined
          ? {}
          : { p_season: opts.opensSeason }),
      });

      // Played, stepped back or stopped by another phone since the read.
      if (moveError?.code === TURN_MOVED) {
        throw new TurnMovedError();
      }

      if (moveError) {
        throw new Error(`Passage au tour suivant: ${moveError.message}`);
      }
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

    async advanceStage(id: GameId, stage: number) {
      const { error } = await supabase.rpc("open_stage", {
        p_game: id,
        p_stage: stage,
      });

      // Opened by another phone, or by a first press whose answer was lost.
      if (error?.code === TURN_MOVED) {
        throw new TurnMovedError();
      }

      if (error) {
        throw new Error(`Passage à la manche suivante: ${error.message}`);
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
      const game = await readTurn(id);

      if (input.shown !== undefined && !stillShown(game, input.shown)) {
        throw new TurnMovedError();
      }

      // One transaction on the locked game row (see `close_phase`): the seconds
      // and the game's step go in together, or not at all.
      const { error } = await supabase.rpc("close_phase", {
        p_game: id,
        p_from: turnRow(game),
        p_phase_key: input.phaseKey,
        p_duration: Math.max(0, Math.round(input.durationS)),
        p_next: await afterPhase(supabase, id, game, input.next),
        ...(input.heldS === undefined ? {} : { p_held: input.heldS }),
      });

      if (error?.code === TURN_MOVED) {
        throw new TurnMovedError();
      }

      if (error) {
        throw new Error(`Passage à la phase suivante: ${error.message}`);
      }
    },

    async addDiceRoll(id: GameId, roll: DiceTap) {
      // The phone names the roll: sent again after a lost answer, it is the
      // same row, not a second one.
      const { error } = await supabase
        .from("dice_rolls")
        .upsert({ id: roll.id, game_id: id, value: roll.value });
      if (error) {
        throw new Error(`Enregistrement du lancer: ${error.message}`);
      }
    },

    async setPlayerSeason(id: GameId, playerId: PlayerId, season: number) {
      const { data, error } = await supabase
        .from("game_players")
        .update({ season })
        .eq("game_id", id)
        .eq("player_id", playerId)
        .select("player_id");
      if (error) {
        throw new Error(`Saison du joueur: ${error.message}`);
      }

      // A write the policies filter out answers with no row and no error.
      if (data.length === 0) {
        throw new Error("Saison du joueur: aucune ligne modifiée");
      }
    },

    async claimMilestone(
      id: GameId,
      playerId: PlayerId,
      milestoneKey: string,
      points?: number,
    ) {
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
          ...(points === undefined ? {} : { points }),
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

    async setMilestonePoints(id: GameId, milestoneKey: string, points: number) {
      const { data, error } = await supabase
        .from("game_milestones")
        .update({ points })
        .eq("game_id", id)
        .eq("milestone_key", milestoneKey)
        .select("milestone_key");
      if (error) {
        throw new Error(`Points du jalon: ${error.message}`);
      }

      // Taken back meanwhile, or filtered out by the policies.
      if (data.length === 0) {
        throw new Error("Points du jalon: aucune ligne modifiée");
      }
    },

    async drawMilestone(id: GameId, milestoneKey: string, drawn: boolean) {
      const { error } = await supabase.rpc("draw_milestone", {
        p_game: id,
        p_key: milestoneKey,
        p_drawn: drawn,
      });
      if (error) {
        throw new Error(`Tirage des jalons: ${error.message}`);
      }
    },
  };
}
