import type { PlayerId, PopulatedGame, StageSpec } from "@/lib/domain";

/** One seat of a game played in seasons, as the play screen shows it. */
export interface SeasonSeat {
  id: PlayerId;
  name: string;
  /** The season this player is in, 1-based. */
  season: number;
  seasonLabel: string;
  /**
   * The turns this player has started: those recorded, and the one being
   * played. The figure the heading gives while they are up.
   */
  turns: number;
  /** It is this player's turn. */
  up: boolean;
  /** This player has passed: no more turns for them. */
  passed: boolean;
}

/** What the seasons are read from. */
type SeasonedGame = Pick<
  PopulatedGame,
  "players" | "turns" | "stagePasses" | "stage" | "currentPlayerId"
> & { boardgame: { stages: StageSpec | null } };

/** The seasons a game is played in, in order; empty for a game with none. */
export function seasonsOf(stages: StageSpec | null): string[] {
  return stages?.seasons ?? [];
}

/**
 * Every seat with its season and its own number of turns, in seat order. Empty
 * for a game with no seasons, which shows none of this.
 */
export function seasonSeats(game: SeasonedGame): SeasonSeat[] {
  const seasons = seasonsOf(game.boardgame.stages);

  if (seasons.length === 0) {
    return [];
  }

  return game.players.map(seat => {
    const season = Math.min(seat.season ?? 1, seasons.length);
    const up = seat.playerId === game.currentPlayerId;
    const played = game.turns.filter(t => t.playerId === seat.playerId).length;

    return {
      id: seat.playerId,
      name: seat.player.name,
      season,
      seasonLabel: seasons[season - 1],
      turns: played + (up ? 1 : 0),
      up,
      passed: game.stagePasses.some(
        p => p.playerId === seat.playerId && p.stage === game.stage,
      ),
    };
  });
}

/**
 * The season the player up may open by ending their turn, or null: in the last
 * one there is none left, and passing takes the button's place.
 */
export function seasonToOpen(game: SeasonedGame): number | null {
  const up = seasonSeats(game).find(seat => seat.up);

  return up !== undefined && up.season < seasonsOf(game.boardgame.stages).length
    ? up.season + 1
    : null;
}
