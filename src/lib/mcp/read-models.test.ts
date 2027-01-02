import { describe, expect, it } from "vitest";

import type {
  Boardgame,
  BoardgameId,
  GameListItem,
  GameStatsRecord,
  Player,
  PlayerId,
  PopulatedGame,
} from "@/lib/domain";

import {
  boardgameStats,
  boardgameSummary,
  gameDetail,
  gameSummary,
  playerStats,
  playerSummary,
  resolveByName,
} from "./read-models";

const CATAN = "bg-catan" as BoardgameId;
const WINGSPAN = "bg-wingspan" as BoardgameId;
const ALICE = "p-alice" as PlayerId;
const BOB = "p-bob" as PlayerId;

const alice = { id: ALICE, name: "Alice", isActive: true } as Player;
const bob = { id: BOB, name: "Bob", isActive: false } as Player;
const catan = {
  id: CATAN,
  name: "Catan",
  kind: "competitive",
  minPlayers: 3,
  maxPlayers: 4,
} as Boardgame;

function party(
  id: string,
  boardgameId: BoardgameId,
  endedAt: string,
  seats: Array<[PlayerId, string, number | null, boolean]>,
  turns: Array<[PlayerId, number]> = [],
): GameStatsRecord {
  return {
    gameId: id as GameStatsRecord["gameId"],
    boardgameId,
    boardgameName: boardgameId === CATAN ? "Catan" : "Wingspan",
    mode: "classic",
    dice: null,
    endedAt,
    players: seats.map(([playerId, name, score, isWinner], seatOrder) => ({
      playerId,
      name,
      seatOrder,
      team: null,
      score,
      isWinner,
    })),
    turns: turns.map(([playerId, durationS]) => ({
      playerId,
      round: 1,
      durationS,
      pauseDurationS: 0,
      overtimeS: 0,
    })),
    diceRolls: [],
  };
}

// Catan twice (Alice then Bob wins), Wingspan once (Alice wins, Bob unscored).
const records = [
  party(
    "g1",
    CATAN,
    "2026-11-01T20:00:00Z",
    [
      [ALICE, "Alice", 10, true],
      [BOB, "Bob", 8, false],
    ],
    [
      [ALICE, 60],
      [BOB, 30],
      [ALICE, 120],
    ],
  ),
  party(
    "g2",
    CATAN,
    "2026-11-08T20:00:00Z",
    [
      [ALICE, "Alice", 7, false],
      [BOB, "Bob", 12, true],
    ],
    [
      [ALICE, 30],
      [BOB, 270],
    ],
  ),
  party("g3", WINGSPAN, "2026-11-15T20:00:00Z", [
    [ALICE, "Alice", 90, true],
    [BOB, "Bob", null, false],
  ]),
];

describe("resolveByName", () => {
  const players = [
    { id: "1", name: "Amélie" },
    { id: "2", name: "Amélie-Rose" },
    { id: "3", name: "Bruno" },
  ];

  it("takes an exact id", () => {
    expect(resolveByName(players, "3", "joueur").name).toBe("Bruno");
  });

  it("prefers the exact name to the longer ones holding it, accents aside", () => {
    expect(resolveByName(players, "amelie", "joueur").id).toBe("1");
  });

  it("takes a single partial match", () => {
    expect(resolveByName(players, "rose", "joueur").id).toBe("2");
  });

  it("names the candidates when several match", () => {
    expect(() => resolveByName(players, "am", "joueur")).toThrow(
      "Plusieurs joueurs correspondent à « am » : Amélie, Amélie-Rose.",
    );
  });

  it("names the namesakes when two share the name", () => {
    const twins = [
      { id: "1", name: "Léa" },
      { id: "2", name: "Lea" },
      { id: "3", name: "Léane" },
    ];

    expect(() => resolveByName(twins, "lea", "joueur")).toThrow(
      "Plusieurs joueurs correspondent à « lea » : Léa, Lea.",
    );
  });

  it("says so when nothing matches", () => {
    expect(() => resolveByName(players, "zoé", "joueur")).toThrow(
      "Aucun joueur ne correspond à « zoé ».",
    );
  });
});

describe("summaries", () => {
  it("counts a game's ended parties", () => {
    expect(boardgameSummary(catan, records)).toEqual({
      id: CATAN,
      name: "Catan",
      kind: "competitive",
      minPlayers: 3,
      maxPlayers: 4,
      endedParties: 2,
    });
  });

  it("counts a player's parties and wins", () => {
    expect(playerSummary(bob, records)).toEqual({
      id: BOB,
      name: "Bob",
      active: false,
      endedParties: 3,
      wins: 1,
    });
  });

  it("names the game of a listed party", () => {
    const item = {
      id: "g1",
      boardgameId: CATAN,
      status: "ended",
      startedAt: "2026-11-01T19:00:00Z",
      endedAt: "2026-11-01T20:00:00Z",
      extensions: [{ name: "Marins" }],
      mode: "classic",
      players: [
        { id: ALICE, name: "Alice", score: 10, isWinner: true, team: null },
      ],
    } as unknown as GameListItem;

    expect(gameSummary(item, new Map([[CATAN, "Catan"]]))).toEqual({
      id: "g1",
      boardgame: "Catan",
      mode: "classic",
      status: "ended",
      startedAt: "2026-11-01T19:00:00Z",
      endedAt: "2026-11-01T20:00:00Z",
      extensions: ["Marins"],
      players: [{ name: "Alice", team: null, score: 10, winner: true }],
    });
    expect(gameSummary(item, new Map()).boardgame).toBeNull();
  });
});

describe("gameDetail", () => {
  it("lists the seats in play order, with each one's turns and time", () => {
    const game = {
      id: "g1",
      boardgame: { name: "Catan" },
      status: "ongoing",
      startedAt: "2026-11-01T19:00:00Z",
      endedAt: null,
      round: 2,
      extensions: [{ name: "Marins" }],
      winThreshold: 10,
      tieBreak: null,
      currentPlayerId: BOB,
      players: [
        {
          playerId: BOB,
          seatOrder: 1,
          team: null,
          score: null,
          scoreBreakdown: null,
          isWinner: false,
          player: { name: "Bob" },
        },
        {
          playerId: ALICE,
          seatOrder: 0,
          team: null,
          score: 4,
          scoreBreakdown: { routes: 2, villes: 2 },
          isWinner: false,
          player: { name: "Alice" },
        },
      ],
      turns: [
        { playerId: ALICE, durationS: 60 },
        { playerId: BOB, durationS: 45 },
        { playerId: ALICE, durationS: 90 },
        { playerId: null, durationS: 10 },
      ],
    } as unknown as PopulatedGame;

    const detail = gameDetail(game);

    expect(detail.players).toEqual([
      {
        name: "Alice",
        seat: 1,
        team: null,
        score: 4,
        scoreBreakdown: { routes: 2, villes: 2 },
        winner: false,
        turns: 2,
        playingMinutes: 2.5,
        averageTurnSeconds: 75,
      },
      {
        name: "Bob",
        seat: 2,
        team: null,
        score: null,
        scoreBreakdown: null,
        winner: false,
        turns: 1,
        playingMinutes: 0.8,
        averageTurnSeconds: 45,
      },
    ]);
    expect(detail.currentPlayer).toBe("Bob");
    expect(detail.extensions).toEqual(["Marins"]);
    expect(detail.laps).toBe(2);
  });

  it("says how it ended for each player in a game won by a camp", () => {
    const seat = { team: null, score: null, scoreBreakdown: null };
    const game = {
      boardgame: {
        name: "Cerbère",
        endCamps: {
          camps: [],
          fates: [{ key: "lost", label: "Perdu", camp: null }],
        },
      },
      extensions: [],
      players: [
        {
          ...seat,
          playerId: ALICE,
          seatOrder: 0,
          isWinner: false,
          endFate: "lost",
          player: { name: "Alice" },
        },
        {
          ...seat,
          playerId: BOB,
          seatOrder: 1,
          isWinner: true,
          endFate: null,
          player: { name: "Bob" },
        },
      ],
      turns: [],
    } as unknown as PopulatedGame;

    expect(gameDetail(game).players.map(p => p.fate)).toEqual(["Perdu", null]);
  });

  it("names nobody when the player on turn is not seated", () => {
    const game = {
      boardgame: { name: "Catan" },
      extensions: [],
      players: [],
      turns: [],
      currentPlayerId: BOB,
    } as unknown as PopulatedGame;

    expect(gameDetail(game).currentPlayer).toBeNull();
  });

  it("names nobody when no one is playing", () => {
    const game = {
      boardgame: { name: "Catan" },
      extensions: [],
      players: [],
      turns: [],
      currentPlayerId: null,
    } as unknown as PopulatedGame;

    expect(gameDetail(game).currentPlayer).toBeNull();
  });
});

describe("playerStats", () => {
  it("sums up a player overall and game by game, most played first", () => {
    expect(playerStats(alice, records, [catan])).toEqual({
      player: "Alice",
      endedParties: 3,
      wins: 2,
      winRate: 67,
      byBoardgame: [
        {
          boardgame: "Catan",
          parties: 2,
          wins: 1,
          bestScore: 10,
          averageScore: 8.5,
          averageTurnSeconds: 70,
          lastPlayedAt: "2026-11-08T20:00:00Z",
        },
        {
          boardgame: "Wingspan",
          parties: 1,
          wins: 1,
          bestScore: 90,
          averageScore: 90,
          averageTurnSeconds: null,
          lastPlayedAt: "2026-11-15T20:00:00Z",
        },
      ],
    });
  });

  it("leaves the figures empty for a player who never finished a party", () => {
    const zoe = { id: "p-zoe", name: "Zoé", isActive: true } as Player;

    expect(playerStats(zoe, records, [])).toEqual({
      player: "Zoé",
      endedParties: 0,
      wins: 0,
      winRate: null,
      byBoardgame: [],
    });
  });

  it("keeps the cooperative parties out of the win rate only", () => {
    const together = { ...records[2], cooperative: true };

    expect(playerStats(alice, [...records, together], [])).toMatchObject({
      endedParties: 4,
      wins: 3,
      winRate: 67,
    });
    expect(playerStats(alice, [together], []).winRate).toBeNull();
  });

  it("leaves the last date empty when no party recorded its end", () => {
    const undated = { ...records[2], endedAt: null };

    expect(
      playerStats(alice, [undated], []).byBoardgame[0].lastPlayedAt,
    ).toBeNull();
  });

  it("gives no score figure for a game never scored", () => {
    const wingspan = playerStats(bob, records, []).byBoardgame.find(
      g => g.boardgame === "Wingspan",
    );

    expect(wingspan?.bestScore).toBeNull();
    expect(wingspan?.averageScore).toBeNull();
  });
});

// Papayoo is won at the low end: Alice wins with 12, Bob ends on 140.
const PAPAYOO = "bg-papayoo" as BoardgameId;
const papayoo = {
  ...catan,
  id: PAPAYOO,
  name: "Papayoo",
  scoring: { winCondition: { type: "lowest" } },
} as unknown as Boardgame;
const papayooParties = [
  {
    ...party("g4", PAPAYOO, "2026-11-20T20:00:00Z", [
      [ALICE, "Alice", 12, true],
      [BOB, "Bob", 140, false],
    ]),
    boardgameName: "Papayoo",
  },
  {
    ...party("g5", PAPAYOO, "2026-11-21T20:00:00Z", [
      [ALICE, "Alice", 30, false],
      [BOB, "Bob", 25, true],
    ]),
    boardgameName: "Papayoo",
  },
];

describe("a game won at the low end", () => {
  it("gives each player their lowest score as their best", () => {
    expect(
      playerStats(bob, papayooParties, [papayoo]).byBoardgame[0].bestScore,
    ).toBe(25);
  });

  it("ranks the game's best scores from the lowest", () => {
    expect(
      boardgameStats(papayoo, papayooParties).bestScores.map(b => b.score),
    ).toEqual([12, 25, 30, 140]);
  });
});

describe("namesakes", () => {
  it("keeps two players of the same name apart", () => {
    const twin = "p-alice-2" as PlayerId;
    const parties = [
      party("g6", CATAN, "2026-11-22T20:00:00Z", [
        [ALICE, "Alice", 10, true],
        [twin, "Alice", 8, false],
      ]),
    ];

    expect(boardgameStats(catan, parties).players).toEqual([
      { name: "Alice", parties: 1, wins: 1 },
      { name: "Alice", parties: 1, wins: 0 },
    ]);
  });

  it("keeps two games of the same name apart", () => {
    const parties = [
      party("g7", CATAN, "2026-11-22T20:00:00Z", [[ALICE, "Alice", 10, true]]),
      {
        ...party("g8", WINGSPAN, "2026-11-23T20:00:00Z", [
          [ALICE, "Alice", 50, true],
        ]),
        boardgameName: "Catan",
      },
    ];

    expect(playerStats(alice, parties, []).byBoardgame).toHaveLength(2);
  });
});

describe("boardgameStats", () => {
  it("sums up a game: time, winning score, best scores, winners", () => {
    expect(boardgameStats(catan, records)).toEqual({
      boardgame: "Catan",
      endedParties: 2,
      averagePlayingMinutes: 4.3,
      averageWinningScore: 11,
      bestScores: [
        { player: "Bob", score: 12, endedAt: "2026-11-08T20:00:00Z" },
        { player: "Alice", score: 10, endedAt: "2026-11-01T20:00:00Z" },
        { player: "Bob", score: 8, endedAt: "2026-11-01T20:00:00Z" },
        { player: "Alice", score: 7, endedAt: "2026-11-08T20:00:00Z" },
      ],
      players: [
        { name: "Alice", parties: 2, wins: 1 },
        { name: "Bob", parties: 2, wins: 1 },
      ],
    });
  });

  it("keeps the order of the parties between two equal scores", () => {
    const parties = [
      party("g9", CATAN, "2026-11-24T20:00:00Z", [
        [ALICE, "Alice", 10, true],
        [BOB, "Bob", 10, true],
      ]),
    ];

    expect(
      boardgameStats(catan, parties).bestScores.map(b => b.player),
    ).toEqual(["Alice", "Bob"]);
  });

  it("is empty for a game never played", () => {
    const other = { ...catan, id: "bg-other" as BoardgameId, name: "Autre" };

    expect(boardgameStats(other, records)).toEqual({
      boardgame: "Autre",
      endedParties: 0,
      averagePlayingMinutes: null,
      averageWinningScore: null,
      bestScores: [],
      players: [],
    });
  });
});

describe("a party played in teams", () => {
  // Alice and Bob win a Catan party together, against no one we track.
  const teamParty: GameStatsRecord = {
    ...party(
      "g4",
      CATAN,
      "2026-11-22T20:00:00Z",
      [
        [ALICE, "Alice", 500, true],
        [BOB, "Bob", 400, true],
      ],
      [
        [ALICE, 9999],
        [BOB, 9999],
      ],
    ),
    mode: "teams",
  };
  const withTeams = [...records, teamParty];
  const boardgames = [catan];

  it("changes no player's parties, wins or records", () => {
    expect(playerSummary(alice, withTeams)).toEqual(
      playerSummary(alice, records),
    );
    expect(playerStats(alice, withTeams, boardgames)).toEqual(
      playerStats(alice, records, boardgames),
    );
  });

  it("changes no game's parties, scores or winners", () => {
    expect(boardgameSummary(catan, withTeams)).toEqual(
      boardgameSummary(catan, records),
    );
    expect(boardgameStats(catan, withTeams)).toEqual(
      boardgameStats(catan, records),
    );
  });

  it("is listed with its mode and each player's team", () => {
    const item = {
      id: "g4",
      boardgameId: CATAN,
      mode: "teams",
      status: "ended",
      startedAt: "2026-11-22T19:00:00Z",
      endedAt: "2026-11-22T20:00:00Z",
      extensions: [],
      players: [
        { id: ALICE, name: "Alice", score: 500, isWinner: true, team: 1 },
        { id: BOB, name: "Bob", score: 400, isWinner: false, team: 2 },
      ],
    } as unknown as GameListItem;

    expect(gameSummary(item, new Map([[CATAN, "Catan"]]))).toMatchObject({
      mode: "teams",
      players: [
        { name: "Alice", team: 1 },
        { name: "Bob", team: 2 },
      ],
    });
  });

  it("gives its mode and each seat's team in detail", () => {
    const game = {
      id: "g4",
      boardgame: { name: "Catan" },
      mode: "teams",
      status: "ended",
      startedAt: null,
      endedAt: null,
      round: 1,
      extensions: [],
      winThreshold: null,
      tieBreak: null,
      currentPlayerId: null,
      players: [
        {
          playerId: ALICE,
          seatOrder: 0,
          team: 2,
          score: 1,
          scoreBreakdown: null,
          isWinner: true,
          player: { name: "Alice" },
        },
      ],
      turns: [],
    } as unknown as PopulatedGame;

    const detail = gameDetail(game);

    expect(detail.mode).toBe("teams");
    expect(detail.players[0].team).toBe(2);
  });
});
