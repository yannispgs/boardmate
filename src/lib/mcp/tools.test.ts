import type { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";

import type {
  Boardgame,
  BoardgameId,
  GameListItem,
  GameStatsRecord,
  Player,
  PlayerId,
  PopulatedGame,
} from "@/lib/domain";

import { type McpRepositories, registerTools, TOOLS } from "./tools";

const CATAN = "bg-catan" as BoardgameId;
const WINGSPAN = "bg-wingspan" as BoardgameId;
const ALICE = "p-alice" as PlayerId;
const BOB = "p-bob" as PlayerId;

const boardgames = [
  { id: CATAN, name: "Catan", kind: "competitive" },
  { id: WINGSPAN, name: "Wingspan", kind: "competitive" },
] as Boardgame[];
const players = [
  { id: ALICE, name: "Alice", isActive: true },
  { id: BOB, name: "Bob", isActive: true },
] as Player[];

function listed(
  id: string,
  boardgameId: BoardgameId,
  seated: PlayerId[],
): GameListItem {
  return {
    id,
    boardgameId,
    status: "ended",
    extensions: [],
    players: seated.map(p => ({
      id: p,
      name: p === ALICE ? "Alice" : "Bob",
      score: 1,
      isWinner: false,
    })),
  } as unknown as GameListItem;
}

const games = [
  listed("g3", WINGSPAN, [ALICE]),
  listed("g2", CATAN, [ALICE, BOB]),
  listed("g1", CATAN, [BOB]),
];

const record = {
  gameId: "g2",
  boardgameId: CATAN,
  boardgameName: "Catan",
  endedAt: "2026-11-08T20:00:00Z",
  players: [
    { playerId: ALICE, name: "Alice", seatOrder: 0, score: 9, isWinner: true },
  ],
  turns: [],
  diceRolls: [],
} as unknown as GameStatsRecord;

function repos(): McpRepositories {
  return {
    games: {
      list: vi.fn(async () => games),
      listStats: vi.fn(async () => [record]),
      getPopulated: vi.fn(async id =>
        id === "g2"
          ? ({
              id: "g2",
              boardgame: { name: "Catan" },
              extensions: [],
              players: [],
              turns: [],
              currentPlayerId: null,
            } as unknown as PopulatedGame)
          : null,
      ),
    },
    players: { list: vi.fn(async () => players) },
    boardgames: { list: vi.fn(async () => boardgames) },
  };
}

/** Runs one tool through its schema, as the server would. */
async function call<Name extends keyof typeof TOOLS>(
  name: Name,
  args: unknown,
  r = repos(),
) {
  const tool = TOOLS[name];

  return tool.run(tool.inputSchema.parse(args) as never, r);
}

describe("connector tools", () => {
  it("lists the games with their ended parties", async () => {
    const result = (await call("list_boardgames", {})) as Array<{
      name: string;
      endedParties: number;
    }>;

    expect(result.map(g => [g.name, g.endedParties])).toEqual([
      ["Catan", 1],
      ["Wingspan", 0],
    ]);
  });

  it("lists the players with their wins", async () => {
    const result = (await call("list_players", {})) as Array<{
      name: string;
      wins: number;
    }>;

    expect(result.map(p => [p.name, p.wins])).toEqual([
      ["Alice", 1],
      ["Bob", 0],
    ]);
  });

  it("lists ended parties by default, filtered by game and player", async () => {
    const r = repos();
    const result = (await call(
      "list_games",
      { boardgame: "catan", player: "bob" },
      r,
    )) as Array<{ id: string; boardgame: string }>;

    expect(r.games.list).toHaveBeenCalledWith({ status: "ended" });
    expect(result).toEqual([
      expect.objectContaining({ id: "g2", boardgame: "Catan" }),
      expect.objectContaining({ id: "g1", boardgame: "Catan" }),
    ]);
  });

  it("caps the list and reads ongoing parties on request", async () => {
    const r = repos();
    const result = (await call(
      "list_games",
      { status: "ongoing", limit: 1 },
      r,
    )) as unknown[];

    expect(r.games.list).toHaveBeenCalledWith({ status: "ongoing" });
    expect(r.players.list).not.toHaveBeenCalled();
    expect(result).toHaveLength(1);
  });

  it("refuses a limit beyond the cap", () => {
    expect(() => TOOLS.list_games.inputSchema.parse({ limit: 500 })).toThrow();
  });

  it("details one party, and says so when there is none", async () => {
    expect(await call("get_game", { id: "g2" })).toEqual(
      expect.objectContaining({ id: "g2", boardgame: "Catan" }),
    );
    await expect(call("get_game", { id: "nope" })).rejects.toThrow(
      "Aucune partie ne porte l'identifiant « nope ».",
    );
  });

  it("sums up a player and a game found by name", async () => {
    expect(await call("player_stats", { player: "ali" })).toEqual(
      expect.objectContaining({ player: "Alice", wins: 1 }),
    );
    expect(await call("boardgame_stats", { boardgame: "Catan" })).toEqual(
      expect.objectContaining({ boardgame: "Catan", endedParties: 1 }),
    );
  });
});

describe("registerTools", () => {
  type Callback = (args: unknown, ctx: unknown) => Promise<unknown>;

  function fakeServer() {
    const registered = new Map<
      string,
      { config: { annotations?: object }; cb: Callback }
    >();
    const server = {
      registerTool: (
        name: string,
        config: { annotations?: object },
        cb: Callback,
      ) => {
        registered.set(name, { config, cb });
      },
    } as unknown as McpServer;

    return { server, registered };
  }

  it("registers every tool as a read", () => {
    const { server, registered } = fakeServer();
    registerTools(server, repos);

    expect([...registered.keys()]).toEqual(Object.keys(TOOLS));
    for (const { config } of registered.values()) {
      expect(config.annotations).toEqual({
        readOnlyHint: true,
        openWorldHint: false,
      });
    }
  });

  it("answers in JSON, with repositories built for the call", async () => {
    const { server, registered } = fakeServer();
    const reposFor = vi.fn(repos);
    const ctx = { http: { authInfo: { token: "t" } } };
    registerTools(server, reposFor);

    const answer = await registered
      .get("player_stats")
      ?.cb({ player: "Bob" }, ctx);

    expect(reposFor).toHaveBeenCalledWith(ctx);
    expect(answer).toEqual({
      content: [{ type: "text", text: expect.stringContaining('"Bob"') }],
    });
  });

  it("turns a failed read into a tool error the model can read", async () => {
    const { server, registered } = fakeServer();
    registerTools(server, repos);

    expect(
      await registered.get("player_stats")?.cb({ player: "x" }, {}),
    ).toEqual({
      isError: true,
      content: [{ type: "text", text: "Aucun joueur ne correspond à « x »." }],
    });
  });

  it.each([
    ["a database error", new Error('relation "games" does not exist')],
    ["a failure that is no Error", "boom"],
  ])("logs %s and answers a generic message", async (_, thrown) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { server, registered } = fakeServer();
    registerTools(server, () => {
      throw thrown;
    });

    expect(await registered.get("list_players")?.cb({}, {})).toEqual({
      isError: true,
      content: [{ type: "text", text: "Lecture impossible." }],
    });
    expect(log).toHaveBeenCalledWith("mcp: tool list_players failed", thrown);

    log.mockRestore();
  });
});
