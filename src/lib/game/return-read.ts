import type { PopulatedGame } from "@/lib/domain";

/** What a played screen shows when the network returns. */
export interface ShownParty {
  game: PopulatedGame | null;
  /** The message on screen is that the party could not be loaded. */
  loadFailed: boolean;
  /**
   * The message on screen is about a change made in the background (a score, a
   * roll): the screen shows it, the database never got it.
   */
  unsaved: boolean;
}

/** What to do with a party read again as the network returned. */
export interface ReturnRead {
  /** Show the party that was read. */
  apply: boolean;
  /** Drop the message on screen: it no longer says anything true. */
  clearError: boolean;
}

/**
 * What the screen does with the party read when the network returns.
 *
 * The end of a party is not followed, as `useStop` does not follow it: the
 * phone that recorded it stays on its reveal while the party is already
 * `ended`, and showing the recap would cut it short. Nor is a finished party
 * swapped for itself, since a correction may be open on it. A load that failed
 * settles both: the screen had already asked for the party and never got it.
 *
 * The message of a failed action stays, so the table knows to do it again —
 * unless the party moved, which is a write that went through and whose answer
 * was lost: an invitation to press again would then play a second turn. A
 * background change never moves the party, so its message stays either way:
 * another phone may be the one that moved it.
 *
 * Nothing read is not a party gone: a session that could not be renewed reads
 * nothing either, and the clock and what is being typed would go with it.
 */
export function returnRead(
  shown: ShownParty,
  read: PopulatedGame | null,
): ReturnRead {
  if (shown.game === null) {
    return { apply: true, clearError: true };
  }

  if (read === null) {
    return { apply: false, clearError: false };
  }

  if (shown.loadFailed) {
    return { apply: true, clearError: true };
  }

  if (read.status === "ended") {
    return { apply: false, clearError: false };
  }

  return { apply: true, clearError: !shown.unsaved && moved(shown.game, read) };
}

/**
 * Whether the table went anywhere between the two. The turns written down are
 * left out on purpose: a turn recorded on a party still standing where it was
 * is an end of turn cut short, and the table has to hear about it.
 */
function moved(shown: PopulatedGame, read: PopulatedGame): boolean {
  return placeOf(shown) !== placeOf(read);
}

const placeOf = (game: PopulatedGame) =>
  [
    game.status,
    game.stage,
    game.phase,
    game.turn,
    game.playStartedAt === null,
  ].join("|");
