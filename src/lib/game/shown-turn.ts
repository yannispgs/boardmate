import type { PopulatedGame } from "@/lib/domain";
import type { ShownTurn } from "@/lib/repositories/types";

/** Where the phone shows the game to be, sent along with every press. */
export function shownTurn(
  game: Pick<PopulatedGame, "turn" | "stage" | "phase" | "currentPlayer">,
): ShownTurn {
  return {
    turn: game.turn,
    stage: game.stage,
    phase: game.phase,
    playerId: game.currentPlayer?.id ?? null,
  };
}

/** The seconds a phase already holds in the stage being played. */
export function heldSeconds(
  game: Pick<PopulatedGame, "stage" | "phaseTimes">,
  phaseKey: string,
): number {
  return (
    game.phaseTimes.find(p => p.stage === game.stage && p.phaseKey === phaseKey)
      ?.durationS ?? 0
  );
}
