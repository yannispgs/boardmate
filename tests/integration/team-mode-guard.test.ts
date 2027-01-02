import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BoardgameId, GameId, PlayerId } from "@/lib/domain";
import { createGameRepository } from "@/lib/supabase/repositories/games";
import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSql } from "./db";

/**
 * The database's own guard on parties played in teams: whatever the app sends,
 * a seat's team agrees with the party's mode, mode and teams are set once, at
 * launch, and a teams party is only ever recorded with every seat on a team
 * and teams of one size — or of two players at the least, where the game's
 * format lets them be uneven.
 */

const CATAN_ID = "78047bc0-5293-4787-be48-ba7339d48c2d" as BoardgameId;

let user: TestUser;
const playerIds: PlayerId[] = [];
const gameIds: GameId[] = [];
const boardgameIds: BoardgameId[] = [];

beforeAll(async () => {
  user = await createTestUser();
  const admin = serviceClient();
  for (const name of ["T-un", "T-deux", "T-trois", "T-quatre", "T-cinq"]) {
    const { data } = await admin
      .from("players")
      .insert({ name: `${name}-${Date.now().toString(36)}` })
      .select("id")
      .single();
    playerIds.push(data?.id as PlayerId);
  }
});

afterAll(async () => {
  const admin = serviceClient();
  if (gameIds.length > 0) {
    await admin.from("games").delete().in("id", gameIds);
  }
  await admin.from("boardgames").delete().in("id", boardgameIds);
  await admin.from("players").delete().in("id", playerIds);
  if (user) {
    await deleteTestUser(user.id);
  }
});

function repo() {
  return createGameRepository(authedClient(user.accessToken));
}

/** A party in teams, one player per team number given. */
async function teamsGame(
  teams: number[],
  boardgameId = CATAN_ID,
): Promise<GameId> {
  const game = await repo().create({
    boardgameId,
    configId: null,
    playerIds: playerIds.slice(0, teams.length),
    teams,
  });
  gameIds.push(game.id);
  return game.id;
}

/** A throwaway game with these `team_formats`, whatever they are. */
async function gameWithFormats(teamFormats: unknown): Promise<BoardgameId> {
  const { data, error } = await serviceClient()
    .from("boardgames")
    .insert({
      name: `T-formats-${Date.now().toString(36)}-${boardgameIds.length}`,
      min_players: 4,
      max_players: 12,
      team_formats: teamFormats as never,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  const id = data?.id as BoardgameId;
  boardgameIds.push(id);
  return id;
}

/** What each branch of the guard answers, word for word. */
const REFUSED = {
  recordedWithoutTeam:
    "team mode: a teams game is recorded with every seat on a team",
  singleTeam: "team mode: a teams game has at least two teams",
  unequalTeams: "team mode: the teams of a game are all of one size",
  loneTeammate: "team mode: every team of this game has at least two players",
  seatWithoutTeam: "team mode: every seat of a teams game is on a team",
  classicSeatOnTeam: "team mode: a classic game seats nobody on a team",
  teamSetOnce: "team mode: a seat's team is set once, at launch",
  modeSetOnce: "team mode: a game's mode is set once, at launch",
};

describe("team mode guard", () => {
  it("records a two-against-two party", async () => {
    const id = await teamsGame([1, 2, 1, 2]);

    await repo().end(id, [playerIds[0], playerIds[2]]);

    expect((await repo().getPopulated(id))?.status).toBe("ended");
  });

  it("refuses to record a teams party with a seat on no team", async () => {
    // No writer can leave a seat of a teams party off a team, so the hole is
    // dug the way a one-off script would: the seat guard switched off for the
    // length of one transaction.
    const id = await teamsGame([1, 2, 1, 2]);
    localSql(`
      begin;
      alter table public.game_players disable trigger guard_seat_team;
      update public.game_players set team = null
       where game_id = '${id}' and player_id = '${playerIds[3]}';
      alter table public.game_players enable trigger guard_seat_team;
      commit;
    `);

    await expect(repo().end(id, [playerIds[0]])).rejects.toThrow(
      REFUSED.recordedWithoutTeam,
    );
    expect((await repo().getPopulated(id))?.status).toBe("ongoing");
  });

  it("refuses to record teams of unequal sizes", async () => {
    const id = await teamsGame([1, 2, 2, 2]);

    await expect(repo().end(id, [playerIds[0]])).rejects.toThrow(
      REFUSED.unequalTeams,
    );
  });

  describe("where the game's format lets the teams be uneven", () => {
    const UNEVEN = {
      players: 4,
      maxPlayers: 12,
      teams: 2,
      alternateSeats: false,
      uneven: true,
      teamsOnly: true,
    };

    it("records two against three", async () => {
      const id = await teamsGame(
        [1, 1, 2, 2, 2],
        await gameWithFormats([UNEVEN]),
      );

      await repo().end(id, [playerIds[0], playerIds[1]]);

      expect((await repo().getPopulated(id))?.status).toBe("ended");
    });

    it("takes a format for one player count alone", async () => {
      const id = await teamsGame(
        [1, 1, 2, 2, 2],
        await gameWithFormats([
          { players: 5, teams: 2, alternateSeats: false, uneven: true },
        ]),
      );

      await repo().end(id, [playerIds[0], playerIds[1]]);

      expect((await repo().getPopulated(id))?.status).toBe("ended");
    });

    it("refuses one against four", async () => {
      const id = await teamsGame(
        [1, 2, 2, 2, 2],
        await gameWithFormats([UNEVEN]),
      );

      await expect(repo().end(id, [playerIds[0]])).rejects.toThrow(
        REFUSED.loneTeammate,
      );
    });

    it("still refuses a single team", async () => {
      const id = await teamsGame(
        [1, 1, 1, 1, 1],
        await gameWithFormats([UNEVEN]),
      );

      await expect(repo().end(id, playerIds)).rejects.toThrow(
        REFUSED.singleTeam,
      );
    });
  });

  it.each([
    ["no format at all", null],
    ["a format that is not uneven", [{ players: 4, maxPlayers: 12, teams: 2 }]],
    ["an uneven format for another table", [{ players: 4, uneven: true }]],
    [
      "an uneven format that stops short",
      [{ players: 2, maxPlayers: 4, uneven: true }],
    ],
    ["no list", { players: 5, uneven: true }],
    ["a bare value", "uneven"],
    ["entries of another shape", [null, 5, "uneven", ["uneven"]]],
    ["a flag of another type", [{ players: 5, uneven: "true" }]],
    ["counts of another type", [{ players: "5", uneven: true }]],
    [
      "a highest count of another type",
      [{ players: 4, maxPlayers: "12", uneven: true }],
    ],
    ["a null highest count", [{ players: 4, maxPlayers: null, uneven: true }]],
  ])("refuses two against three with %s", async (_case, formats) => {
    const id = await teamsGame([1, 1, 2, 2, 2], await gameWithFormats(formats));

    await expect(repo().end(id, [playerIds[0]])).rejects.toThrow(
      REFUSED.unequalTeams,
    );
  });

  it("refuses to record a teams party with a single team", async () => {
    const id = await teamsGame([1, 1, 1, 1]);

    await expect(repo().end(id, playerIds.slice(0, 4))).rejects.toThrow(
      REFUSED.singleTeam,
    );
  });

  it("refuses to seat a player on a team in a classic party", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds: playerIds.slice(0, 3),
    });
    gameIds.push(game.id);

    const { error } = await serviceClient().from("game_players").insert({
      game_id: game.id,
      player_id: playerIds[3],
      seat_order: 3,
      team: 1,
    });
    expect(error?.message).toBe(REFUSED.classicSeatOnTeam);
  });

  it("refuses to seat a player on no team in a teams party", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds: playerIds.slice(0, 3),
      teams: [1, 2, 1],
    });
    gameIds.push(game.id);

    const { error } = await serviceClient().from("game_players").insert({
      game_id: game.id,
      player_id: playerIds[3],
      seat_order: 3,
      team: null,
    });
    expect(error?.message).toBe(REFUSED.seatWithoutTeam);
  });

  it("refuses to switch a party's mode once it is set", async () => {
    const classic = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(classic.id);
    const teams = await teamsGame([1, 2, 1, 2]);

    for (const [id, mode] of [
      [classic.id, "teams"],
      [teams, "classic"],
    ] as const) {
      const { error } = await serviceClient()
        .from("games")
        .update({ mode })
        .eq("id", id);
      expect(error?.message).toBe(REFUSED.modeSetOnce);
    }

    // Writing the mode it already has changes nothing, and is let through.
    const { error } = await serviceClient()
      .from("games")
      .update({ mode: "teams" })
      .eq("id", teams);
    expect(error).toBeNull();
  });

  it("refuses to change a seat's team once it is set, even once the party is over", async () => {
    const classic = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(classic.id);
    const id = await teamsGame([1, 2, 1, 2]);

    const changeTeam = async (
      gameId: GameId,
      playerId: PlayerId,
      team: number | null,
    ) =>
      (
        await serviceClient()
          .from("game_players")
          .update({ team })
          .eq("game_id", gameId)
          .eq("player_id", playerId)
      ).error?.message;

    // Onto a team, off a team, across to the other one: all set once.
    expect(await changeTeam(classic.id, playerIds[0], 1)).toBe(
      REFUSED.teamSetOnce,
    );
    expect(await changeTeam(id, playerIds[0], null)).toBe(REFUSED.teamSetOnce);
    expect(await changeTeam(id, playerIds[0], 2)).toBe(REFUSED.teamSetOnce);

    // Writing the team it already has changes nothing, and is let through.
    expect(await changeTeam(id, playerIds[0], 1)).toBeUndefined();

    await repo().end(id, [playerIds[0], playerIds[2]]);

    expect(await changeTeam(id, playerIds[1], 1)).toBe(REFUSED.teamSetOnce);
    const seats = (await repo().getPopulated(id))?.players.map(p => p.team);
    expect(seats).toEqual([1, 2, 1, 2]);
  });
});
