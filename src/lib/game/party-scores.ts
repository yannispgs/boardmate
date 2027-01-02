/**
 * The scores of a party read as one table's — how low, how high, how spread —
 * and placed among the same figures of the parties before it. It compares the
 * table with earlier tables, never a player with himself.
 *
 * Nothing here says which end is good: on a game where the smallest score wins,
 * the lowest score is still the lowest.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { GameStatsRecord, PopulatedGame } from "@/lib/domain";
import {
  comparableScores,
  partyIdentityOf,
  tableScores,
} from "./comparable-parties";
import type { FigureStanding } from "./figure-standing";
import { figureStanding, NUMBER_STYLE } from "./figure-standing";
import { hasPlayStats } from "./turn-time";

export type ScoreFigureKey =
  "lowestScore" | "highestScore" | "scoreRange" | "meanScore";

export interface PartyScoreMeasure extends FigureStanding {
  key: ScoreFigureKey;
  value: number;
}

function scoreFigures(
  scores: readonly number[],
): Record<ScoreFigureKey, number> {
  const lowestScore = Math.min(...scores);
  const highestScore = Math.max(...scores);

  return {
    lowestScore,
    highestScore,
    scoreRange: highestScore - lowestScore,
    meanScore: scores.reduce((sum, s) => sum + s, 0) / scores.length,
  };
}

/** The figures in reading order. */
const KEYS: readonly ScoreFigureKey[] = [
  "lowestScore",
  "highestScore",
  "scoreRange",
  "meanScore",
];

/**
 * Whether this party's scores can be read as a table's: everyone for himself,
 * no cooperative game — whose seats share one result — and every seat scored.
 */
export function showsPartyScores(
  game: Readonly<Pick<PopulatedGame, "mode" | "boardgame" | "players">>,
): boolean {
  return (
    game.mode !== "teams" &&
    game.boardgame.kind !== "cooperative" &&
    tableScores(game.players) !== null
  );
}

/**
 * Whether the finished screen has anything to say about the party itself: its
 * time and manches, its scores, or both.
 */
export function hasPartyPanel(
  game: Readonly<Pick<PopulatedGame, "mode" | "boardgame" | "players">>,
): boolean {
  return hasPlayStats(game.boardgame) || showsPartyScores(game);
}

/** Tonight's score figures, each placed among the parties before it. */
export function partyScoreMeasures(
  game: Readonly<PopulatedGame>,
  records: readonly GameStatsRecord[],
): PartyScoreMeasure[] {
  const scores = tableScores(game.players);

  if (scores === null) {
    return [];
  }

  const tonight = scoreFigures(scores);
  // Papayoo shares out the same 250 points every deal: the mean is the
  // rulebook's, not the evening's.
  const keys =
    game.boardgame.scoring?.totalSum == null
      ? KEYS
      : KEYS.filter(key => key !== "meanScore");
  const past = comparableScores(records, partyIdentityOf(game)).map(
    scoreFigures,
  );

  return keys.map(key => {
    return {
      key,
      value: tonight[key],
      ...figureStanding(
        past.map(p => p[key]),
        tonight[key],
        NUMBER_STYLE,
      ),
    };
  });
}
