/**
 * Pure turn / round rotation logic.
 *
 * `turn` is a 1-based **global** counter. The active seat and the round are
 * *derived* from it, so there is no separate "current player" state that can
 * drift out of sync (a deliberate change from board-nest, which stored and
 * mutated `currentPlayer` directly).
 */

import type { GameTurn, PlayerId, TurnMode } from "@/lib/domain";

/**
 * How many turns make up one round: one per player for sequential games, but a
 * single shared turn for simultaneous ones (everyone plays at once). Feed this
 * as the `seatCount` of the rotation functions below.
 */
export function turnsPerRound(mode: TurnMode, playerCount: number): number {
  return mode === "simultaneous" ? 1 : playerCount;
}

export interface TurnPosition {
  /** 1-based round number. */
  round: number;
  /** 0-based index into the seat-ordered players. */
  seatIndex: number;
}

/** Round and active seat for a given global turn number. */
export function turnPosition(turn: number, seatCount: number): TurnPosition {
  if (!Number.isInteger(turn) || turn < 1) {
    throw new Error("turn must be a positive integer");
  }
  if (!Number.isInteger(seatCount) || seatCount < 1) {
    throw new Error("seatCount must be a positive integer");
  }
  const zero = turn - 1;
  return {
    round: Math.floor(zero / seatCount) + 1,
    seatIndex: zero % seatCount,
  };
}

export interface AdvancedTurn extends TurnPosition {
  /** The next global turn number. */
  turn: number;
}

/** Advances to the next turn, returning its number, round and active seat. */
export function advanceTurn(turn: number, seatCount: number): AdvancedTurn {
  const next = turn + 1;
  return { turn: next, ...turnPosition(next, seatCount) };
}

/**
 * Whether `turn` closes its own lap — the last seat to play before the round
 * number changes. Always true in a simultaneous game, where the lap *is* one
 * shared turn.
 */
export function closesRound(turn: number, seatCount: number): boolean {
  return turnPosition(turn, seatCount).seatIndex === seatCount - 1;
}

/**
 * Whether `turn` is the very last turn of a fixed-length game — the last seat of
 * the final round — after which the game ends. Always false when there is no
 * round limit. The last turn is `roundLimit * seatCount` (round `roundLimit`,
 * seat `seatCount - 1`).
 */
export function isFinalTurn(
  turn: number,
  seatCount: number,
  roundLimit: number | null,
): boolean {
  if (roundLimit === null) {
    return false;
  }

  const { round, seatIndex } = turnPosition(turn, seatCount);

  return round === roundLimit && seatIndex === seatCount - 1;
}

/** What {@link undoableTurn} reads off a recorded turn. */
export type UndoableTurn = Pick<GameTurn, "turnNo" | "stage" | "playerId">;

/**
 * The turn « Tour précédent » would hand back, or null when there is none.
 *
 * Only the turn just recorded — the one whose number is right behind the
 * game's — and only while the table is still where that turn left it: a
 * player is up, the turn had one (a simultaneous round has nobody to hand
 * back to), and no manche or generation has closed since. A closed one has
 * had its goal scored, its passes cleared and its phase banked; reopening it
 * is a correction, not a mistapped button.
 */
export function undoableTurn<T extends UndoableTurn>(
  game: { turn: number; stage: number; currentPlayerId: PlayerId | null },
  turns: readonly T[],
): T | null {
  if (game.currentPlayerId === null) {
    return null;
  }

  const last = turns.find(t => t.turnNo === game.turn - 1);

  if (last === undefined || last.playerId === null) {
    return null;
  }

  return last.stage === null || last.stage === game.stage ? last : null;
}
