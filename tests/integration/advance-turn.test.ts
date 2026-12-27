import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BoardgameId, GameId, PlayerId } from "@/lib/domain";
import { TurnMovedError } from "@/lib/repositories/errors";
import type { GameRepository, ShownTurn } from "@/lib/repositories/types";
import type { Json } from "@/lib/supabase/database.types";
import { createGameRepository } from "@/lib/supabase/repositories/games";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
  userWith,
} from "./client";

// « Tour suivant » is one transaction (`advance_turn`): a turn is recorded
// once, with its pass and its phase, or not at all.

type AdvanceOptions = NonNullable<Parameters<GameRepository["advanceTurn"]>[5]>;

const ADVANCE_CALL = "/rpc/advance_turn";

/** A pass in Terraforming Mars' turn phase, with the production after it. */
const MARS_PASS: AdvanceOptions = {
  advance: "pass",
  passing: true,
  phaseOut: { index: 2, stageEnds: false },
  phaseKey: "projects",
};

/** The figures of a ten-second turn, as the function takes them. */
const TEN_SECONDS = {
  duration_s: 10,
  pause_count: 0,
  pause_duration_s: 0,
  overtime_s: 0,
  simultaneous: false,
  staged: true,
  blocked_by_player_id: null,
  waited_s: null,
};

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

describe("advance_turn — a turn is recorded once", () => {
  it("ends the turn once when two phones press together", async () => {
    const id = await startGame("Catan");
    // Both have read the game on turn 1 before either writes anything.
    let waiting = 0;
    let release = () => {};
    const bothRead = new Promise<void>(resolve => {
      release = resolve;
    });
    const together: typeof fetch = async (input, init) => {
      if (String(input).includes(ADVANCE_CALL)) {
        waiting += 1;

        if (waiting === 2) {
          release();
        }

        await bothRead;
      }

      return fetch(input, init);
    };

    const both = await Promise.allSettled([
      phone(together).advanceTurn(id, 10, 0, 0, 0, { shown: firstTurn() }),
      phone(together).advanceTurn(id, 11, 0, 0, 0, { shown: firstTurn() }),
    ]);
    const refused = both.filter(r => r.status === "rejected");

    expect(refused).toHaveLength(1);
    expect(refused[0]?.reason).toBeInstanceOf(TurnMovedError);

    const after = await books(id);

    expect(after.turn).toBe(2);
    expect(after.playerId).toBe(playerIds[1]);
    expect(after.turns.map(t => t.turn_no)).toEqual([1]);
  });

  it("records a press once when its first try never left the phone", async () => {
    const id = await startGame("Catan");
    const before = await books(id);
    let cut = true;
    const flaky = phone(async (input, init) => {
      if (cut && String(input).includes(ADVANCE_CALL)) {
        cut = false;

        throw new TypeError("network lost");
      }

      return fetch(input, init);
    });

    await expect(flaky.advanceTurn(id, 10, 0, 0, 0)).rejects.toThrow(
      /Passage au tour suivant/,
    );
    expect(await books(id)).toEqual(before);

    await flaky.advanceTurn(id, 14, 0, 0, 0);
    const after = await books(id);

    expect(after.turn).toBe(2);
    expect(after.turns).toEqual([
      {
        turn_no: 1,
        player_id: playerIds[0],
        round: 1,
        stage: null,
        duration_s: 14,
      },
    ]);
  });

  // The turn number stands still through all of these, and where the game goes
  // next was worked out from what they change.
  it.each<{ what: string; move: (id: GameId) => Promise<void> }>([
    {
      what: "the phase was closed",
      move: id =>
        phone().endPhase(id, {
          stage: 1,
          phaseKey: "discovery",
          durationS: 5,
          next: { index: 1, stageEnds: false },
        }),
    },
    {
      what: "the generation was closed",
      move: async id => {
        await admin.from("games").update({ stage: 2 }).eq("id", id);
      },
    },
    {
      what: "somebody else was put in the seat",
      move: id => phone().setSeatOrder(id, [...playerIds].reverse()),
    },
  ])("refuses the turn when $what since it was read", async ({ move }) => {
    const id = await startGame("Terraforming Mars");
    const late = phone(async (input, init) => {
      if (String(input).includes(ADVANCE_CALL)) {
        await move(id);
      }

      return fetch(input, init);
    });

    await expect(
      late.advanceTurn(id, 10, 0, 0, 0, MARS_PASS),
    ).rejects.toBeInstanceOf(TurnMovedError);
    expect(await books(id)).toMatchObject({ turn: 1, turns: [], passed: [] });
  });

  it.each<{ what: string; shown: Partial<ShownTurn> }>([
    { what: "a turn already played", shown: { turn: 0 } },
    { what: "another generation", shown: { stage: 2 } },
    { what: "another phase", shown: { phase: 1 } },
    { what: "somebody else up", shown: { playerId: null } },
  ])("refuses a phone that shows $what", async ({ shown }) => {
    const id = await startGame("Terraforming Mars");
    const before = await books(id);
    const press = (what: ShownTurn) =>
      phone().advanceTurn(id, 10, 0, 0, 0, { ...MARS_PASS, shown: what });

    await expect(press({ ...firstTurn(), ...shown })).rejects.toBeInstanceOf(
      TurnMovedError,
    );
    expect(await books(id)).toEqual(before);

    await press(firstTurn());
    expect((await books(id)).turn).toBe(2);
  });

  it("does not stop a party on a last pass sent twice", async () => {
    const id = await startGame("Everdell");
    const pass = (shown: ShownTurn) =>
      phone().advanceTurn(id, 10, 0, 0, 0, {
        advance: "pass",
        single: true,
        passing: true,
        shown,
      });

    await pass(firstTurn());
    const second = { ...firstTurn(), turn: 2, playerId: playerIds[1] ?? null };

    await pass(second);
    const before = await books(id);

    // The third player is the last one in: taken for theirs, the press the
    // second one sends again would stop the party.
    await expect(pass(second)).rejects.toBeInstanceOf(TurnMovedError);
    expect(await books(id)).toEqual(before);
  });

  it("stops a party whose turn is already written under another round", async () => {
    const id = await startGame("Catan");

    await admin.from("game_turns").insert({
      game_id: id,
      player_id: playerIds[0],
      round: 2,
      turn_no: 1,
      duration_s: 30,
    });

    const { error } = await authedClient(user.accessToken).rpc("stop_game", {
      p_game: id,
      p_closing_turn: { ...TEN_SECONDS, staged: false },
    });

    expect(error).toBeNull();
    expect((await books(id)).turns.map(t => t.duration_s)).toEqual([30]);
  });

  it("refuses a second row for a turn, whoever writes it", async () => {
    const id = await startGame("Catan");
    const row = {
      game_id: id,
      player_id: playerIds[0],
      round: 1,
      turn_no: 1,
      duration_s: 10,
    };
    const first = await authedClient(user.accessToken)
      .from("game_turns")
      .insert(row);

    expect(first.error).toBeNull();

    const byPhone = await authedClient(user.accessToken)
      .from("game_turns")
      .insert(row);
    const byServer = await admin.from("game_turns").insert(row);

    expect(byPhone.error?.code).toBe("23505");
    expect(byServer.error?.code).toBe("23505");
  });

  it("carries on from what an older version of the app left half written", async () => {
    const id = await startGame("Terraforming Mars");

    // Cut before the game moved: the turn and its pass are in, turn 1 is on.
    await admin.from("game_turns").insert({
      game_id: id,
      player_id: playerIds[0],
      round: 1,
      turn_no: 1,
      stage: 1,
      duration_s: 30,
    });
    await admin
      .from("game_stage_passes")
      .insert({ game_id: id, player_id: playerIds[0], stage: 1 });

    await phone().advanceTurn(id, 35, 0, 0, 0, MARS_PASS);
    const after = await books(id);

    expect(after.turn).toBe(2);
    expect(after.playerId).toBe(playerIds[1]);
    expect(after.turns.map(t => t.duration_s)).toEqual([30]);
    expect(after.passed).toEqual([playerIds[0]]);
  });
});

describe("advance_turn — the pass and the phase go with the turn", () => {
  it("banks the phase once, and nothing of a turn whose step is refused", async () => {
    const id = await startGame("Terraforming Mars");

    await phone().advanceTurn(id, 10, 0, 0, 0, MARS_PASS);
    await phone().advanceTurn(id, 10, 1, 5, 0, MARS_PASS);
    const before = await books(id);
    const lastPass = (from: Json, stage: number) =>
      authedClient(user.accessToken).rpc("advance_turn", {
        p_game: id,
        p_from: from,
        p_turn: TEN_SECONDS,
        p_next: { turn: 4, round: 1, stage, phase: 2, player_id: null },
        p_passing: true,
        p_phase_key: "projects",
      });
    const thirdUp = {
      turn: 3,
      stage: 1,
      phase: 0,
      player_id: playerIds[2] ?? null,
    };

    // No stage 0: the last of the four writes fails, and takes the others back.
    expect((await lastPass(thirdUp, 0)).error?.code).toBe("23514");
    expect(await books(id)).toEqual(before);
    expect(before.phases).toEqual([]);

    await phone().advanceTurn(id, 10, 0, 0, 0, MARS_PASS);
    const after = await books(id);

    expect(after).toMatchObject({
      turn: 4,
      stage: 1,
      phase: 2,
      playerId: null,
    });
    expect(after.passed).toHaveLength(3);
    // Three turns of 10 s, and the 5 s of pause taken in one of them.
    expect(after.phases).toEqual([{ phase_key: "projects", duration_s: 35 }]);

    // The same press again, its answer lost: the phone still shows the third
    // player up, and has no turn to end.
    await expect(
      phone().advanceTurn(id, 10, 0, 0, 0, {
        ...MARS_PASS,
        shown: { turn: 3, stage: 1, phase: 0, playerId: playerIds[2] ?? null },
      }),
    ).rejects.toBeInstanceOf(TurnMovedError);
    expect(await books(id)).toEqual(after);

    // Nor does the base take it from a phone that would ask all the same.
    const nobodyUp = { turn: 4, stage: 1, phase: 2, player_id: null };

    expect((await lastPass(nobodyUp, 1)).error?.code).toBe("BMTRN");
    expect(await books(id)).toEqual(after);
  });

  // The screens do not follow one another: a phone left on the first phase
  // closes it over a generation everybody has since passed.
  it.each([true, false])(
    "finds its way back to the phase after the turns (passing: %s)",
    async passing => {
      const id = await startGame("Terraforming Mars");

      for (const seconds of [10, 10, 10]) {
        await phone().advanceTurn(id, seconds, 0, 0, 0, MARS_PASS);
      }

      await phone().endPhase(id, {
        stage: 1,
        phaseKey: "discovery",
        durationS: 5,
        next: { index: 1, stageEnds: false },
      });
      const stepped = await books(id);

      expect(stepped).toMatchObject({ phase: 1, playerId: null });

      await phone().advanceTurn(id, 10, 0, 0, 0, { ...MARS_PASS, passing });
      const after = await books(id);

      expect(after).toMatchObject({ stage: 1, phase: 2, playerId: null });
      // Nothing was played: no turn, no pass, no second for the phase.
      expect(after.turns).toEqual(stepped.turns);
      expect(after.passed).toEqual(stepped.passed);
      expect(after.phases).toEqual(stepped.phases);
    },
  );

  it("adds the turns to what the phase already holds", async () => {
    const id = await startGame("Terraforming Mars");

    await admin.from("game_phases").insert({
      game_id: id,
      stage: 1,
      phase_key: "projects",
      duration_s: 100,
      laps: 2,
    });

    for (const seconds of [10, 20, 30]) {
      await phone().advanceTurn(id, seconds, 0, 0, 0, MARS_PASS);
    }

    const { data } = await admin
      .from("game_phases")
      .select("duration_s, laps")
      .eq("game_id", id);

    expect(data).toEqual([{ duration_s: 160, laps: 2 }]);
  });

  it("numbers the turns of the last player in, playing one after the other", async () => {
    const id = await startGame("Everdell");
    const play = (passing: boolean) =>
      phone().advanceTurn(id, 10, 0, 0, 0, {
        advance: "pass",
        single: true,
        passing,
      });

    await play(true);
    await play(true);
    expect(await books(id)).toMatchObject({ playerId: playerIds[2], round: 1 });

    await play(false);
    expect(await books(id)).toMatchObject({ playerId: playerIds[2], round: 2 });

    await play(false);
    const after = await books(id);

    expect(after).toMatchObject({ playerId: playerIds[2], round: 3 });
    expect(after.turns.map(t => t.round)).toEqual([1, 1, 1, 2]);
  });

  it("logs no turn when nobody was up, and moves the game on", async () => {
    const id = await startGame("Catan");

    await admin.from("games").update({ current_player_id: null }).eq("id", id);
    await phone().advanceTurn(id, 10, 0, 0, 0);

    expect(await books(id)).toMatchObject({ turn: 2, turns: [] });
  });
});

describe("advance_turn — who may end a turn", () => {
  const nextTurn = (id: GameId) => ({
    p_game: id,
    p_from: {
      turn: 1,
      stage: 1,
      phase: 0,
      player_id: playerIds[0] ?? null,
    },
    p_turn: { ...TEN_SECONDS, staged: false },
    p_next: {
      turn: 2,
      round: 1,
      stage: 1,
      phase: 0,
      player_id: playerIds[1] ?? null,
    },
  });

  it("refuses an account that may only look, and an anonymous visitor", async () => {
    const id = await startGame("Catan");
    const before = await books(id);
    const viewer = await userWith(["games.read"]);

    try {
      const refused = createGameRepository(viewer.db).advanceTurn(
        id,
        10,
        0,
        0,
        0,
      );

      // Not « the turn moved »: it did not, and he would press again.
      await expect(refused).rejects.toThrow(/Passage au tour suivant/);

      const direct = await viewer.db.rpc("advance_turn", nextTurn(id));
      const anonymous = await anonClient().rpc("advance_turn", nextTurn(id));

      expect(direct.error?.code).toBe("42501");
      expect(anonymous.error?.code).toBe("42501");
      expect(await books(id)).toEqual(before);
    } finally {
      await viewer.dispose();
    }
  });

  it("tells a player the turn moved when the party has ended meanwhile", async () => {
    const id = await startGame("Catan");
    const player = await userWith(["games.read", "games.updateLive"]);

    try {
      await createGameRepository(player.db).advanceTurn(id, 10, 0, 0, 0);
      expect((await books(id)).turn).toBe(2);

      await phone().end(id, [playerIds[0] as PlayerId]);
      const late = await player.db.rpc("advance_turn", {
        ...nextTurn(id),
        p_from: {
          turn: 2,
          stage: 1,
          phase: 0,
          player_id: playerIds[1] ?? null,
        },
      });

      expect(late.error?.code).toBe("BMTRN");
      expect((await books(id)).turns).toHaveLength(1);
    } finally {
      await player.dispose();
    }
  });
});
