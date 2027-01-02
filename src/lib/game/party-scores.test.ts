import { describe, expect, it } from "vitest";

import type {
  BoardgameId,
  GameId,
  GameStatsRecord,
  PlayerId,
  PopulatedGame,
} from "@/lib/domain";
import {
  hasPartyPanel,
  partyScoreMeasures,
  showsPartyScores,
} from "./party-scores";

const SPLITO = "bg-splito" as BoardgameId;

/** Tonight, reduced to what the scores read of a game. */
function game(
  scores: ReadonlyArray<number | null>,
  patch: Readonly<{
    mode?: PopulatedGame["mode"];
    kind?: "competitive" | "cooperative";
    timed?: boolean;
    totalSum?: number;
  }> = {},
): PopulatedGame {
  return {
    id: "g-tonight",
    boardgameId: SPLITO,
    mode: patch.mode ?? "classic",
    extensions: [],
    players: scores.map(score => ({ score })),
    boardgame: {
      kind: patch.kind ?? "competitive",
      timed: patch.timed ?? false,
      stages: null,
      scoring:
        patch.totalSum === undefined ? null : { totalSum: patch.totalSum },
      roundLimitByPlayers: {},
    },
  } as unknown as PopulatedGame;
}

function record(gameId: string, scores: readonly number[]): GameStatsRecord {
  return {
    gameId: gameId as GameId,
    boardgameId: SPLITO,
    boardgameName: "Splito",
    mode: "classic",
    dice: null,
    endedAt: null,
    players: scores.map((score, seat) => ({
      playerId: `p-${seat}` as PlayerId,
      name: `J${seat}`,
      seatOrder: seat,
      team: null,
      isWinner: false,
      score,
    })),
    turns: [],
    diceRolls: [],
  };
}

describe("showsPartyScores", () => {
  it("reads the scores of a table where everyone plays for himself", () => {
    expect(showsPartyScores(game([3, 45]))).toBe(true);
  });

  it.each([
    ["teams", game([3, 45], { mode: "teams" })],
    ["a cooperative game", game([3, 45], { kind: "cooperative" })],
    ["a seat left unscored", game([3, null])],
    ["a single seat", game([45])],
  ])("has nothing to say about %s", (_, tonight) => {
    expect(showsPartyScores(tonight)).toBe(false);
  });
});

describe("hasPartyPanel", () => {
  it("has a panel for the scores alone", () => {
    expect(hasPartyPanel(game([3, 45]))).toBe(true);
  });

  it("has a panel for the time alone", () => {
    expect(hasPartyPanel(game([null, null], { timed: true }))).toBe(true);
  });

  it("has none when there is neither", () => {
    expect(hasPartyPanel(game([null, null]))).toBe(false);
  });
});

describe("partyScoreMeasures", () => {
  it("reads the lowest, the highest, the spread and the mean", () => {
    const measures = partyScoreMeasures(game([60, 180, 90]), []);

    expect(measures.map(m => [m.key, m.value])).toEqual([
      ["lowestScore", 60],
      ["highestScore", 180],
      ["scoreRange", 120],
      ["meanScore", 110],
    ]);
  });

  // Papayoo: 250 points a deal, whoever takes them.
  it("drops the mean of a game that always shares out the same points", () => {
    const measures = partyScoreMeasures(
      game([100, 150, 0], { totalSum: 250 }),
      [],
    );

    expect(measures.map(m => m.key)).toEqual([
      "lowestScore",
      "highestScore",
      "scoreRange",
    ]);
  });

  it("gives the values alone on a first party", () => {
    const measures = partyScoreMeasures(game([3, 45]), []);

    expect(measures.every(m => m.gauge === null)).toBe(true);
    expect(measures.every(m => m.delta === null)).toBe(true);
    expect(measures.every(m => m.rank === null)).toBe(true);
  });

  it("places each figure among the same figure of the past parties", () => {
    const measures = partyScoreMeasures(game([60, 180]), [
      record("g-1", [3, 45]),
      record("g-2", [9, 51]),
    ]);
    const [lowest, highest, range] = measures;

    expect(lowest.delta?.text).toBe("+54");
    expect(highest.rank).toEqual({ end: "top", place: 1, total: 3 });
    // 120 points of spread against 42 and 42.
    expect(range.gauge?.fill).toBe(1);
  });

  it("has no figure without scores to read", () => {
    expect(partyScoreMeasures(game([null, null]), [])).toEqual([]);
  });
});
