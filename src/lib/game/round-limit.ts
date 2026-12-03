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
