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

/**
 * The database's own guard on parties played in teams: whatever the app sends,
 * a seat's team agrees with the party's mode, and a teams party is only ever
 * recorded with every seat on a team and teams of one size.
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
    // A seat can't be left off a team once the party is in teams, so the hole
    // is dug the other way round: the seats first, the mode after.
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);
    const { error } = await serviceClient()
      .from("games")
      .update({ mode: "teams" })
      .eq("id", game.id);
    expect(error).toBeNull();

    await expect(repo().end(game.id, [playerIds[0]])).rejects.toThrow(
      /team mode/,
    );
    expect((await repo().getPopulated(game.id))?.status).toBe("ongoing");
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
});
