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
 * and teams of one size.
 */

const CATAN_ID = "78047bc0-5293-4787-be48-ba7339d48c2d" as BoardgameId;

let user: TestUser;
const playerIds: PlayerId[] = [];
const gameIds: GameId[] = [];

beforeAll(async () => {
  user = await createTestUser();
  const admin = serviceClient();
  for (const name of ["T-un", "T-deux", "T-trois", "T-quatre"]) {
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
  await admin.from("players").delete().in("id", playerIds);
  if (user) {
    await deleteTestUser(user.id);
  }
});

function repo() {
  return createGameRepository(authedClient(user.accessToken));
}

async function teamsGame(teams: number[]): Promise<GameId> {
  const game = await repo().create({
    boardgameId: CATAN_ID,
    configId: null,
    playerIds,
    teams,
  });
  gameIds.push(game.id);
  return game.id;
}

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

    await expect(repo().end(id, [playerIds[0]])).rejects.toThrow(/team mode/);
    expect((await repo().getPopulated(id))?.status).toBe("ongoing");
  });

  it("refuses to record teams of unequal sizes", async () => {
    const id = await teamsGame([1, 2, 2, 2]);

    await expect(repo().end(id, [playerIds[0]])).rejects.toThrow(/team mode/);
  });

  it("refuses to record a teams party with a single team", async () => {
    const id = await teamsGame([1, 1, 1, 1]);

    await expect(repo().end(id, playerIds)).rejects.toThrow(/team mode/);
  });

  it("refuses a team on a seat of a classic party", async () => {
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
    expect(error?.message).toMatch(/team mode/);

    const { error: update } = await serviceClient()
      .from("game_players")
      .update({ team: 1 })
      .eq("game_id", game.id)
      .eq("player_id", playerIds[0]);
    expect(update?.message).toMatch(/team mode/);
  });

  it("refuses a seat on no team in a teams party", async () => {
    const id = await teamsGame([1, 2, 1, 2]);

    const { error } = await serviceClient()
      .from("game_players")
      .update({ team: null })
      .eq("game_id", id)
      .eq("player_id", playerIds[0]);
    expect(error?.message).toMatch(/team mode/);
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
      expect(error?.message).toMatch(/team mode/);
    }

    // Writing the mode it already has changes nothing, and is let through.
    const { error } = await serviceClient()
      .from("games")
      .update({ mode: "teams" })
      .eq("id", teams);
    expect(error).toBeNull();
  });

  it("refuses to move a seat to another team, even once the party is over", async () => {
    const id = await teamsGame([1, 2, 1, 2]);

    const { error } = await serviceClient()
      .from("game_players")
      .update({ team: 2 })
      .eq("game_id", id)
      .eq("player_id", playerIds[0]);
    expect(error?.message).toMatch(/team mode/);

    await repo().end(id, [playerIds[0], playerIds[2]]);

    const { error: afterEnd } = await serviceClient()
      .from("game_players")
      .update({ team: 1 })
      .eq("game_id", id)
      .eq("player_id", playerIds[1]);
    expect(afterEnd?.message).toMatch(/team mode/);

    const seats = (await repo().getPopulated(id))?.players.map(p => p.team);
    expect(seats).toEqual([1, 2, 1, 2]);
  });
});
