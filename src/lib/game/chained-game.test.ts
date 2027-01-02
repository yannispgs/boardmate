import { describe, expect, it } from "vitest";

import type {
  BoardgameId,
  ConfigId,
  ExtensionId,
  ExtensionScenarioId,
  GameSessionId,
  PlayerId,
  ScoringSpec,
} from "@/lib/domain";

import {
  type ChainableGame,
  chainedGame,
  chainedSeats,
  chainedTable,
  justEnded,
  ledBy,
} from "./chained-game";

const PAPAYOO: ScoringSpec = {
  timing: "final",
  entry: "total",
  winCondition: { type: "lowest" },
  totalSum: 250,
};

/** The party on the table, with only what dealing the next one reads. */
function game(patch: Partial<ChainableGame> = {}): ChainableGame {
  return {
    sessionId: "evening" as GameSessionId,
    boardgameId: "papayoo" as BoardgameId,
    configId: null,
    configValues: null,
    boardgame: { scoring: PAPAYOO },
    players: [
      { playerId: "a" as PlayerId, seatOrder: 0 },
      { playerId: "b" as PlayerId, seatOrder: 1 },
    ],
    extensions: [],
    ...patch,
  };
}

describe("chainedGame", () => {
  it("sits the same table back down, in the same seats", () => {
    expect(chainedGame(game()).playerIds).toEqual(["a", "b"]);
  });

  it("reads the seats rather than the order the players came in", () => {
    const shuffled = game({
      players: [
        { playerId: "c" as PlayerId, seatOrder: 2 },
        { playerId: "a" as PlayerId, seatOrder: 0 },
        { playerId: "b" as PlayerId, seatOrder: 1 },
      ],
    });

    expect(chainedGame(shuffled).playerIds).toEqual(["a", "b", "c"]);
  });

  it("keeps the config the party was launched with", () => {
    const configured = game({
      configId: "cfg" as ConfigId,
      configValues: { timerBaseS: 90 },
    });
    const next = chainedGame(configured);

    expect(next.configId).toBe("cfg");
    expect(next.configValues).toEqual({ timerBaseS: 90 });
  });

  it("keeps the extensions, each with the scenario it was set up with", () => {
    const extended = game({
      extensions: [
        {
          id: "marins" as ExtensionId,
          scenarioId: "quatre-iles" as ExtensionScenarioId,
        },
        { id: "villes" as ExtensionId, scenarioId: null },
      ],
    });
    const next = chainedGame(extended);

    expect(next.extensionIds).toEqual(["marins", "villes"]);
    // An extension with no scenario to pick leaves nothing behind.
    expect(next.scenarioByExtension).toEqual({ marins: "quatre-iles" });
  });

  it("leaves the scores empty on a game counted at the end", () => {
    expect(chainedGame(game()).initialScore).toBeNull();
  });

  it("seats a live-scored game at its starting score", () => {
    const catan = game({
      boardgame: {
        scoring: {
          timing: "live",
          entry: "total",
          winCondition: { type: "highest" },
          startScore: 2,
        },
      },
    });

    expect(chainedGame(catan).initialScore).toBe(2);
  });

  it("files the next deal under the same evening", () => {
    expect(chainedGame(game()).sessionId).toBe("evening");
  });
});

describe("justEnded", () => {
  const now = Date.parse("2026-09-04T21:00:00.000Z");

  const at = (iso: string) => {
    return justEnded(iso, now);
  };

  it.each([
    ["the moment it closed", "2026-09-04T21:00:00.000Z"],
    ["a quarter of an hour ago", "2026-09-04T20:45:00.000Z"],
    ["just inside the hour", "2026-09-04T20:00:01.000Z"],
  ])("keeps the table sat down %s", (_case, endedAt) => {
    expect(at(endedAt)).toBe(true);
  });

  it.each([
    ["on the hour itself", "2026-09-04T20:00:00.000Z"],
    ["earlier the same evening", "2026-09-04T18:30:00.000Z"],
    ["a month ago", "2026-08-04T21:00:00.000Z"],
  ])("lets the table get up %s", (_case, endedAt) => {
    expect(at(endedAt)).toBe(false);
  });

  it("forgives a closing time a moment ahead of the reading clock", () => {
    expect(at("2026-09-04T21:00:30.000Z")).toBe(true);
  });

  it("sits a party recorded away from the app outside the window", () => {
    expect(at("2025-01-03T11:00:00.000Z")).toBe(false);
  });

  it("offers nothing on a party that never closed", () => {
    expect(justEnded(null, now)).toBe(false);
  });

  it("offers nothing on a closing time that is not one", () => {
    expect(justEnded("hier soir", now)).toBe(false);
  });
});

describe("chainedSeats", () => {
  const players = [
    { playerId: "c" as PlayerId, seatOrder: 2 },
    { playerId: "a" as PlayerId, seatOrder: 0 },
    { playerId: "b" as PlayerId, seatOrder: 1 },
  ];

  function order(leader: string | null) {
    return chainedSeats(players, leader as PlayerId | null).map(
      p => p.playerId,
    );
  }

  it("keeps the seats when nobody was drawn", () => {
    expect(order(null)).toEqual(["a", "b", "c"]);
  });

  it("turns the table so the drawn player leads, neighbours kept", () => {
    expect(order("b")).toEqual(["b", "c", "a"]);
  });

  it("keeps the seats for a player who is not at the table", () => {
    expect(order("z")).toEqual(["a", "b", "c"]);
  });
});

describe("chainedGame with a leader", () => {
  it("seats the party the wheel chose", () => {
    const players = game().players;
    const last = players[players.length - 1];

    expect(chainedGame(game(), last.playerId).playerIds[0]).toBe(last.playerId);
  });
});

describe("chainedGame with players who came or went", () => {
  const table = ["b", "z"] as PlayerId[];

  it("seats the table it is given, in its order", () => {
    expect(chainedGame(game(), null, table).playerIds).toEqual(["b", "z"]);
  });

  it("turns that table to the drawn player", () => {
    expect(chainedGame(game(), "z" as PlayerId, table).playerIds).toEqual([
      "z",
      "b",
    ]);
  });

  it("keeps the rest of the setup as it was", () => {
    const before = chainedGame(game());
    const after = chainedGame(game(), null, table);

    expect({ ...after, playerIds: [] }).toEqual({ ...before, playerIds: [] });
  });
});

describe("ledBy", () => {
  it("turns the table so the leader starts, neighbours kept", () => {
    expect(ledBy(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
  });

  it("leaves the table as it is with no leader, or one not at it", () => {
    expect(ledBy(["a", "b"], null)).toEqual(["a", "b"]);
    expect(ledBy(["a", "b"], "z")).toEqual(["a", "b"]);
  });

  it("finds the leader the way it is told to", () => {
    const seats = [{ id: "a" }, { id: "b" }];

    expect(ledBy(seats, { id: "b" }, (s, l) => s.id === l.id)).toEqual([
      { id: "b" },
      { id: "a" },
    ]);
  });
});

describe("chainedGame in teams", () => {
  const ids = ["a", "b", "c", "d"] as PlayerId[];
  const [a, b, c, d] = ids;
  const teamGame = (patch: Partial<ChainableGame> = {}) =>
    game({
      mode: "teams",
      boardgame: {
        scoring: PAPAYOO,
        teamFormats: [{ players: 4, teams: 2, alternateSeats: true }],
      },
      players: ids.map((playerId, seatOrder) => ({
        playerId,
        seatOrder,
        team: (seatOrder % 2) + 1,
      })),
      ...patch,
    });

  it("deals the same teams again", () => {
    const next = chainedGame(teamGame());

    expect(next.playerIds).toEqual([a, b, c, d]);
    expect(next.teams).toEqual([1, 2, 1, 2]);
  });

  it("turns the teams round with the lead", () => {
    expect(chainedGame(teamGame(), b)).toMatchObject({
      playerIds: [b, c, d, a],
      teams: [2, 1, 2, 1],
    });
  });

  it("reseats teammates picked side by side, then turns to the lead", () => {
    expect(chainedTable(teamGame(), null, [a, c, b, d])).toEqual({
      playerIds: [a, b, c, d],
      teams: [1, 2, 1, 2],
    });
    expect(chainedTable(teamGame(), d, [a, c, b, d])).toEqual({
      playerIds: [d, a, b, c],
      teams: [2, 1, 2, 1],
    });
  });

  it("deals a classic party once the table no longer fits the teams", () => {
    const e = "e" as PlayerId;

    expect(chainedGame(teamGame(), null, [a, b, c, e]).teams).toBeUndefined();
    expect(chainedGame(teamGame(), null, [a, b, c]).teams).toBeUndefined();
    expect(chainedGame(teamGame(), null, [a, c, b, e]).playerIds).toEqual([
      a,
      c,
      b,
      e,
    ]);
  });

  it("deals a classic party from lopsided, unnumbered or formatless teams", () => {
    const lopsided = teamGame({
      players: ids.map((playerId, seatOrder) => ({
        playerId,
        seatOrder,
        team: seatOrder === 3 ? 2 : 1,
      })),
    });
    const unnumbered = teamGame({
      players: ids.map((playerId, seatOrder) => ({ playerId, seatOrder })),
    });
    const formatless = teamGame({ boardgame: { scoring: PAPAYOO } });

    expect(chainedGame(lopsided).teams).toBeUndefined();
    expect(chainedGame(unnumbered).teams).toBeUndefined();
    expect(chainedGame(formatless).teams).toBeUndefined();
  });

  describe("only ever played in teams", () => {
    const e = "e" as PlayerId;
    const codeNames = (patch: Partial<ChainableGame> = {}) =>
      teamGame({
        boardgame: {
          scoring: null,
          teamFormats: [
            {
              players: 4,
              maxPlayers: 12,
              teams: 2,
              alternateSeats: false,
              uneven: true,
              teamsOnly: true,
            },
          ],
        },
        ...patch,
      });

    it("seats a newcomer on a team, the others kept in theirs", () => {
      expect(chainedTable(codeNames(), null, [a, b, c, d, e])).toEqual({
        playerIds: [a, b, c, d, e],
        teams: [1, 2, 1, 2, 1],
      });
    });

    it("keeps uneven teams that still hold", () => {
      const five = codeNames({
        players: [...ids, e].map((playerId, seatOrder) => ({
          playerId,
          seatOrder,
          team: seatOrder < 2 ? 1 : 2,
        })),
      });

      expect(chainedTable(five).teams).toEqual([1, 1, 2, 2, 2]);
      // One of the two goes home: the larger team gives a player up.
      expect(chainedTable(five, null, [a, c, d, e]).teams).toEqual([
        1, 2, 2, 1,
      ]);
    });

    it("deals teams after a party recorded everyone for himself", () => {
      const classic = codeNames({
        mode: "classic",
        players: ids.map((playerId, seatOrder) => ({ playerId, seatOrder })),
      });

      expect(chainedTable(classic).teams).toEqual([1, 2, 1, 2]);
    });
  });

  it("carries no teams from a classic party", () => {
    expect("teams" in chainedGame(game())).toBe(false);
  });
});
