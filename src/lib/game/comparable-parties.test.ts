import { describe, expect, it } from "vitest";

import type {
  BoardgameId,
  GameId,
  GameStatsRecord,
  PlayerId,
  PopulatedGame,
} from "@/lib/domain";
import type { PartyIdentity, ScorePartyIdentity } from "./comparable-parties";
import {
  comparableParties,
  comparableScores,
  partyIdentityOf,
  tableScores,
} from "./comparable-parties";

const MARS = "bg-mars" as BoardgameId;
const CATAN = "bg-catan" as BoardgameId;

/** One turn — enough for a party to count as having been timed at all. */
const A_TURN = {
  playerId: "p-0" as PlayerId,
  round: 1,
  durationS: 60,
  pauseDurationS: 0,
  overtimeS: 0,
};

/**
 * A finished party reduced to what the basket rule looks at — timed by default,
 * since a party that left no trail is now the exception the rule is about.
 */
function record(
  gameId: string,
  boardgameId: BoardgameId,
  seats: number,
  trail: Partial<Pick<GameStatsRecord, "turns" | "phaseTimes">> = {},
): GameStatsRecord {
  return {
    gameId: gameId as GameId,
    boardgameId,
    boardgameName: "—",
    mode: "classic",
    dice: null,
    endedAt: null,
    players: Array.from({ length: seats }, (_, seat) => {
      return {
        playerId: `p-${seat}` as PlayerId,
        name: `J${seat}`,
        seatOrder: seat,
        team: null,
        isWinner: seat === 0,
        score: null,
      };
    }),
    turns: [A_TURN],
    diceRolls: [],
    ...trail,
  };
}

const TONIGHT: PartyIdentity = {
  id: "g-tonight" as GameId,
  boardgameId: MARS,
  playerCount: 3,
  atTableSize: false,
};

describe("comparableParties", () => {
  const history = [
    record("g-1", MARS, 3),
    record("g-2", MARS, 4),
    record("g-tonight", MARS, 3),
    record("g-3", CATAN, 3),
  ];

  it("keeps the other parties of the same game, tonight excepted", () => {
    const basket = comparableParties(history, TONIGHT);

    expect(basket.map(r => r.gameId)).toEqual(["g-1", "g-2"]);
  });

  // A game the flag leaves out barely moves with the seat count, and the wider
  // basket is the fuller one.
  it("ignores the table size unless the game says it counts", () => {
    const basket = comparableParties(history, {
      ...TONIGHT,
      atTableSize: true,
    });

    expect(basket.map(r => r.gameId)).toEqual(["g-1"]);
  });

  // A party keyed in after the fact measures as zero on every figure, and a
  // zero in the basket pins the low end of every bar drawn against it.
  it("drops a party that left no trail of the time it took", () => {
    const basket = comparableParties(
      [record("g-1", MARS, 3), record("g-typed", MARS, 3, { turns: [] })],
      TONIGHT,
    );

    expect(basket.map(r => r.gameId)).toEqual(["g-1"]);
  });

  // A generation closed without anybody taking a turn still spent real minutes
  // drafting, and the phase rows hold them.
  it("keeps a party timed by its phases alone", () => {
    const basket = comparableParties(
      [
        record("g-phases", MARS, 3, {
          turns: [],
          phaseTimes: [{ stage: 1, phaseKey: "draft", durationS: 90 }],
        }),
      ],
      TONIGHT,
    );

    expect(basket.map(r => r.gameId)).toEqual(["g-phases"]);
  });
});

/** The same party with its seats scored, and no turn: keyed in afterwards. */
function keyedIn(
  gameId: string,
  scores: ReadonlyArray<number | null>,
  patch: Partial<GameStatsRecord> = {},
): GameStatsRecord {
  const base = record(gameId, MARS, scores.length, { turns: [] });

  return {
    ...base,
    players: base.players.map((p, seat) => ({ ...p, score: scores[seat] })),
    ...patch,
  };
}

const TONIGHT_SCORES: ScorePartyIdentity = { ...TONIGHT, setup: "" };

describe("comparableScores", () => {
  // Most of a table's history was typed in afterwards: no duration, real scores.
  it("keeps the parties keyed in without a single turn", () => {
    expect(
      comparableScores([keyedIn("g-typed", [60, 80, 90])], TONIGHT_SCORES),
    ).toEqual([[60, 80, 90]]);
  });

  it("leaves tonight and the other games out", () => {
    const history = [
      keyedIn("g-tonight", [1, 2, 3]),
      keyedIn("g-other", [4, 5, 6], { boardgameId: CATAN }),
    ];

    expect(comparableScores(history, TONIGHT_SCORES)).toEqual([]);
  });

  it("narrows to the table size only where it counts", () => {
    const history = [
      keyedIn("g-three", [1, 2, 3]),
      keyedIn("g-four", [1, 2, 3, 4]),
    ];

    expect(comparableScores(history, TONIGHT_SCORES)).toHaveLength(2);
    expect(
      comparableScores(history, { ...TONIGHT_SCORES, atTableSize: true }),
    ).toEqual([[1, 2, 3]]);
  });

  it("compares a party only with those played with the same extensions", () => {
    const marine = [{ name: "Marins", scenarioName: null, sortOrder: 1 }];
    const history = [
      keyedIn("g-base", [1, 2]),
      keyedIn("g-marins", [3, 4], { extensions: marine }),
    ];

    expect(comparableScores(history, TONIGHT_SCORES)).toEqual([[1, 2]]);
    expect(
      comparableScores(history, { ...TONIGHT_SCORES, setup: "Marins" }),
    ).toEqual([[3, 4]]);
  });

  it("drops a party with a seat left unscored, or a single seat", () => {
    const history = [keyedIn("g-hole", [1, null]), keyedIn("g-solo", [40])];

    expect(comparableScores(history, TONIGHT_SCORES)).toEqual([]);
  });
});

describe("tableScores", () => {
  it("reads the scores of a fully scored table", () => {
    expect(tableScores([{ score: 0 }, { score: -3 }])).toEqual([0, -3]);
  });
});

describe("partyIdentityOf", () => {
  /** A game reduced to what the baskets read of it. */
  function game(
    boardgame: Readonly<{
      playerCountSensitive?: boolean;
      roundLimitByPlayers?: Record<string, number>;
    }> = {},
  ): PopulatedGame {
    return {
      id: "g-tonight",
      boardgameId: MARS,
      players: [{}, {}, {}],
      extensions: [
        {
          name: "Marins",
          sortOrder: 1,
          scenarios: [],
          scenarioId: null,
        },
      ],
      boardgame: {
        scoring: {
          playerCountSensitive: boardgame.playerCountSensitive ?? false,
        },
        roundLimitByPlayers: boardgame.roundLimitByPlayers ?? {},
      },
    } as unknown as PopulatedGame;
  }

  it("reads the table, the extensions and whether the size counts", () => {
    expect(partyIdentityOf(game())).toEqual({
      id: "g-tonight",
      boardgameId: MARS,
      playerCount: 3,
      atTableSize: false,
      setup: "Marins",
    });
  });

  it.each([
    ["its scores move with the table", { playerCountSensitive: true }],
    ["its length depends on the table", { roundLimitByPlayers: { "3": 10 } }],
  ])("compares at the table size when %s", (_, boardgame) => {
    expect(partyIdentityOf(game(boardgame)).atTableSize).toBe(true);
  });
});
