import type { GameStatus } from "@/lib/domain";

/**
 * Whether the table is still setting the game up: every game opens on that
 * phase, the clock stopped and nothing played, until somebody launches it.
 *
 * A turn already recorded means the game was launched whatever the date says —
 * a party opened by a phone that predates the phase never wrote one.
 */
export function isPreparing(game: {
  status: GameStatus;
  playStartedAt: string | null;
  turns: readonly unknown[];
}): boolean {
  return (
    game.status === "ongoing" &&
    game.playStartedAt === null &&
    game.turns.length === 0
  );
}
