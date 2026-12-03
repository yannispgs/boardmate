import type { Boardgame } from "@/lib/domain";

/**
 * How many tours this game lasts with `players` at the table: its count for
 * that many players when it has one, its single count otherwise — null for a
 * game with no fixed length.
 */
export function roundLimitFor(
  boardgame: Pick<Boardgame, "roundLimit" | "roundLimitByPlayers">,
  players: number,
): number | null {
  return boardgame.roundLimitByPlayers[players] ?? boardgame.roundLimit;
}

/**
 * Per-player tour counts as stored, kept to the entries that make sense — a
 * whole number of players, a positive whole count — whatever the JSON holds.
 */
export function parseRoundLimitByPlayers(raw: unknown): Record<number, number> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(raw).flatMap(([players, limit]) => {
      const seats = Number(players);

      return Number.isInteger(seats) &&
        seats > 0 &&
        Number.isInteger(limit) &&
        (limit as number) > 0
        ? [[seats, limit as number]]
        : [];
    }),
  );
}

/**
 * The tables the editor offers a tour count for: every number of players the
 * box allows (from `min` to `max`, when both are known and at most 11 apart),
 * plus any count already stored outside them — so that a changed box neither
 * hides a count still in force nor drops it on save. Empty when the box allows
 * a single number and nothing is stored: the general count already says it.
 */
export function roundLimitTables(
  min: number | null,
  max: number | null,
  stored: readonly number[],
): number[] {
  const box =
    min !== null &&
    max !== null &&
    Number.isInteger(min) &&
    Number.isInteger(max) &&
    min >= 1 &&
    max > min &&
    max - min <= 10
      ? Array.from({ length: max - min + 1 }, (_, i) => min + i)
      : [];

  return [...new Set([...box, ...stored])].sort((a, b) => a - b);
}

/** The tour counts typed in the editor, kept to the whole positive ones. */
export function roundLimitsFromInputs(
  inputs: Readonly<Record<number, string>>,
): Record<number, number> {
  return parseRoundLimitByPlayers(
    Object.fromEntries(
      Object.entries(inputs).map(([n, typed]) => [
        n,
        Number(typed.trim() || Number.NaN),
      ]),
    ),
  );
}
