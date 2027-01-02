import { afterAll, beforeAll } from "vitest";

import type { BoardgameId, GameId, PlayerId } from "@/lib/domain";
import type { ShownTurn } from "@/lib/repositories/types";
import { createGameRepository } from "@/lib/supabase/repositories/games";

import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";

// A table of three for the tests of what a press writes: the phones around it,
// the parties they start, and the books they write in.

/** The figures of a ten-second turn, as the function takes them. */
export const TEN_SECONDS = {
  duration_s: 10,
  pause_count: 0,
  pause_duration_s: 0,
  overtime_s: 0,
  simultaneous: false,
  staged: true,
  blocked_by_player_id: null,
  waited_s: null,
};

/** Sits the table before the file's tests, and clears it all away after. */
export function seatTable() {
  const admin = serviceClient();
  const playerIds: PlayerId[] = [];
  const gameIds: GameId[] = [];
  let user: TestUser;

  beforeAll(async () => {
    user = await createTestUser();
    const suffix = Date.now().toString(36);
    const { data } = await admin
      .from("players")
      .insert(
        ["T-un", "T-deux", "T-trois"].map(n => ({ name: `${n}-${suffix}` })),
      )
      .select("id");

    playerIds.push(...(data ?? []).map(p => p.id as PlayerId));
  });

  afterAll(async () => {
    await admin.from("games").delete().in("id", gameIds);
    await admin.from("players").delete().in("id", playerIds);
    await deleteTestUser(user.id);
  });

  /** A phone at the table; `fetch` stands between it and the base. */
  function phone(fetch?: typeof globalThis.fetch) {
    return createGameRepository(authedClient(user.accessToken, fetch));
  }

  async function startGame(boardgame: string): Promise<GameId> {
    const { data } = await admin
      .from("boardgames")
      .select("id")
      .eq("name", boardgame)
      .single();
    const game = await phone().create({
      boardgameId: data?.id as BoardgameId,
      configId: null,
      playerIds,
    });

    gameIds.push(game.id);

    return game.id;
  }

  /** What a phone shows of a party nobody has played yet. */
  const firstTurn = (): ShownTurn => ({
    turn: 1,
    stage: 1,
    phase: 0,
    playerId: playerIds[0] ?? null,
  });

  /** Everything « Tour suivant » writes, as the books hold it. */
  async function books(id: GameId) {
    const { data } = await admin
      .from("games")
      .select(
        "turn, round, stage, phase, current_player_id, game_turns(turn_no, player_id, round, stage, duration_s), game_stage_passes(player_id), game_phases(phase_key, duration_s)",
      )
      .eq("id", id)
      .single();

    if (data === null) {
      throw new Error("the game is not in the books");
    }

    return {
      turn: data.turn,
      round: data.round,
      stage: data.stage,
      phase: data.phase,
      playerId: data.current_player_id,
      turns: [...data.game_turns].sort((a, b) => a.turn_no - b.turn_no),
      passed: data.game_stage_passes.map(p => p.player_id),
      phases: data.game_phases,
    };
  }

  /** The database as a phone at the table reaches it, through `fetch` if any. */
  const db = (fetch?: typeof globalThis.fetch) =>
    authedClient(user.accessToken, fetch);

  return { admin, playerIds, db, phone, startGame, firstTurn, books };
}

/** Whether a request goes to `call`. */
export function goesTo(input: RequestInfo | URL, call: string): boolean {
  const url = input instanceof Request ? input.url : input.toString();

  return url.includes(call);
}

/** A `fetch` that reaches the base, but whose first answer to `call` is lost. */
export function losingAnswer(call: string): typeof fetch {
  let lost = false;

  return async (input, init) => {
    const answer = await fetch(input, init);

    if (!lost && goesTo(input, call)) {
      lost = true;

      throw new TypeError("network lost");
    }

    return answer;
  };
}

/** A `fetch` that holds `call` until two phones have reached it. */
export function meetingAt(call: string): typeof fetch {
  let waiting = 0;
  let release = () => {};
  const bothThere = new Promise<void>(resolve => {
    release = resolve;
  });

  return async (input, init) => {
    if (goesTo(input, call)) {
      waiting += 1;

      if (waiting === 2) {
        release();
      }

      await bothThere;
    }

    return fetch(input, init);
  };
}
