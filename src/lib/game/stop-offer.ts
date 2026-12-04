import { closesRound, isFinalTurn } from "./turn";

/**
 * Whether « Terminer la partie » is on offer right now, and how:
 *
 * - `hidden` — the party cannot end on this turn;
 * - `plain` — it ends here by the rules (the last seat of the last lap, or of
 *   any lap for a game played out to the end of the lap);
 * - `confirm` — it may end at any moment, mid-lap included (Catan: the player
 *   reaching 10 wins on his own turn). Nothing says the turn in progress is
 *   the last one, so the table is asked, by the name of whoever is up.
 */
export type StopOffer = "hidden" | "plain" | "confirm";

export function stopOffer({
  turn,
  seatCount,
  roundLimit,
  roundEnd,
  turnCountVaries,
}: Readonly<{
  turn: number;
  /** Turns per lap: the seats, or one for a game played all at once. */
  seatCount: number;
  /** The fixed number of laps, or null for a game that runs open-ended. */
  roundLimit: number | null;
  /** The game plays the lap out once somebody has reached the target. */
  roundEnd: boolean;
  /** « La partie peut s'arrêter en plein tour de table ». */
  turnCountVaries: boolean;
}>): StopOffer {
  if (roundLimit !== null && !turnCountVaries) {
    return isFinalTurn(turn, seatCount, roundLimit) ? "plain" : "hidden";
  }

  if (roundEnd && !turnCountVaries) {
    return closesRound(turn, seatCount) ? "plain" : "hidden";
  }

  return "confirm";
}
