import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type {
  BoardgameId,
  ConfigId,
  ExtensionId,
  ExtensionScenarioId,
  GameId,
  GameTurnId,
  PlayerId,
} from "@/lib/domain";
import {
  AlreadyClaimedError,
  AlreadyEndedError,
  ScoringLockedError,
  TurnMovedError,
} from "@/lib/repositories/errors";
import type { ScoringLock } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import { createGameRepository } from "@/lib/supabase/repositories/games";
import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSupabaseEnv } from "./env";
import { goesTo } from "./table";

/** One tap on the dice bar, as a phone names it. */
const tap = (value: number) => ({ id: crypto.randomUUID(), value });

const CATAN_ID = "78047bc0-5293-4787-be48-ba7339d48c2d" as BoardgameId;

let user: TestUser;
const playerIds: PlayerId[] = [];
const gameIds: GameId[] = [];
let configId: ConfigId;
/** A fourth seat, for the two-against-two team parties only. */
let fourthId: PlayerId | undefined;

beforeAll(async () => {
  user = await createTestUser();
  const admin = serviceClient();
  // Three players seated p0, p1, p2 (service role bypasses RLS for setup).
  // Names stay ≤ 20 chars (DB constraint): a base36 timestamp keeps them short.
  for (const name of ["P-un", "P-deux", "P-trois"]) {
    const { data } = await admin
      .from("players")
      .insert({ name: `${name}-${Date.now().toString(36)}` })
      .select("id")
      .single();
    playerIds.push(data?.id as PlayerId);
  }
  const { data: cfg } = await admin
    .from("configs")
    .insert({
      boardgame_id: CATAN_ID,
      name: `cfg-${Date.now()}`,
      values: { pointsToWin: 10 },
    })
    .select("id")
    .single();
  configId = cfg?.id as ConfigId;
});

afterAll(async () => {
  const admin = serviceClient();
  for (const id of gameIds) {
    await admin.from("games").delete().eq("id", id);
  }
  await admin.from("configs").delete().eq("id", configId);
  await admin.from("players").delete().in("id", playerIds);
  if (fourthId) {
    await admin.from("players").delete().eq("id", fourthId);
  }
  if (user) {
    await deleteTestUser(user.id);
  }
});

function repo() {
  return createGameRepository(authedClient(user.accessToken));
}

describe("games adapter — creation & population", () => {
  it("creates a game with seated players and the first player active", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    gameIds.push(game.id);

    expect(game.status).toBe("ongoing");
    expect(game.round).toBe(1);
    expect(game.turn).toBe(1);
    expect(game.currentPlayerId).toBe(playerIds[0]);
    expect(game.endedAt).toBeNull();
    // No recap snapshot was passed → the column stays null.
    expect(game.configValues).toBeNull();

    // No initialScore → every player's score stays null (final/unscored games).
    const populated = await repo().getPopulated(game.id);

    expect(populated?.players.map(p => p.score)).toEqual([null, null, null]);
  });

  it("opens on its preparation, and is launched once whoever taps first", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    gameIds.push(game.id);

    expect(game.playStartedAt).toBeNull();

    await repo().launch(game.id);

    const launched = await repo().getPopulated(game.id);
    const at = launched?.playStartedAt;

    expect(at).not.toBeNull();

    // A second phone tapping a moment later leaves the first launch's date.
    await repo().launch(game.id);

    expect((await repo().getPopulated(game.id))?.playStartedAt).toBe(at);
  });

  it("opens a session of one when the party names none", async () => {
    const first = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    const second = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });

    gameIds.push(first.id, second.id);

    // Two parties that have nothing to do with each other must not end up
    // folded into the same row of the list.
    expect(first.sessionId).not.toBe(second.sessionId);
  });

  it("files a chained party under the session it was dealt from", async () => {
    const first = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    const next = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
      sessionId: first.sessionId,
    });

    gameIds.push(first.id, next.id);

    expect(next.sessionId).toBe(first.sessionId);
  });

  it("reads a sitting back oldest first, and only that sitting", async () => {
    const first = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    const next = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
      sessionId: first.sessionId,
    });
    // Another evening entirely, which must not leak into the recap.
    const other = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });

    gameIds.push(first.id, next.id, other.id);

    const sitting = await repo().listBySession(first.sessionId);

    // Oldest first: the party on the table is the last line, and its position
    // in this list is the number the play screen puts on it.
    expect(sitting.map(g => g.id)).toEqual([first.id, next.id]);
    // The participants come with it — the evening's tally is computed from
    // them, nothing about a sitting being stored.
    expect(sitting[0].players).toHaveLength(playerIds.length);
  });

  it("seeds every player's score at initialScore for live-scored games", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
      initialScore: 2,
    });
    gameIds.push(game.id);

    // Catan starts everyone at 2, so no player is ever left unscored.
    const populated = await repo().getPopulated(game.id);

    expect(populated?.players.map(p => p.score)).toEqual([2, 2, 2]);
  });

  it("rescore records per-category detail and re-derives the winner", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    gameIds.push(game.id);

    // First ended with player 0 as the winner…
    await repo().end(game.id, [playerIds[0]]);
    // …then the category detail is filled, making player 1 the top total.
    await repo().rescore(
      game.id,
      [playerIds[1]],
      [
        { playerId: playerIds[0], score: 8, breakdown: { a: 3, b: 5 } },
        { playerId: playerIds[1], score: 12, breakdown: { a: 7, b: 5 } },
        { playerId: playerIds[2], score: 4, breakdown: { a: 1, b: 3 } },
      ],
    );

    const populated = await repo().getPopulated(game.id);
    const byId = new Map(populated?.players.map(p => [p.playerId, p]));

    // The previous winner is reset; the recomputed one is set.
    expect(byId.get(playerIds[0])?.isWinner).toBe(false);
    expect(byId.get(playerIds[1])?.isWinner).toBe(true);
    expect(byId.get(playerIds[1])?.score).toBe(12);
    expect(byId.get(playerIds[0])?.scoreBreakdown).toEqual({ a: 3, b: 5 });
  });

  it("rescore corrects totals, clears a detail that no longer adds up, and moves the crown", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().end(
      game.id,
      [playerIds[0]],
      [
        { playerId: playerIds[0], score: 10, breakdown: { a: 10 } },
        { playerId: playerIds[1], score: 9, breakdown: { a: 9 } },
        { playerId: playerIds[2], score: 3, breakdown: { a: 3 } },
      ],
      { tied: [playerIds[0]], steps: [], shared: false },
    );

    // Typed back as totals: player 1 was really on 11, and the old detail no
    // longer adds up to anybody's total — so it goes.
    await repo().rescore(
      game.id,
      [playerIds[1]],
      [
        { playerId: playerIds[0], score: 10, breakdown: null },
        { playerId: playerIds[1], score: 11, breakdown: null },
        { playerId: playerIds[2], score: 3, breakdown: null },
      ],
      null,
    );

    const populated = await repo().getPopulated(game.id);
    const byId = new Map(populated?.players.map(p => [p.playerId, p]));

    expect(byId.get(playerIds[0])?.isWinner).toBe(false);
    expect(byId.get(playerIds[1])?.isWinner).toBe(true);
    expect(byId.get(playerIds[1])?.score).toBe(11);

    expect(byId.get(playerIds[1])?.scoreBreakdown).toBeNull();
    expect(populated?.tieBreak).toBeNull();
  });

  it("snapshots recap-tweaked config values and resolves the threshold from them", async () => {
    // The launch recap can tweak the score-to-reach for one game only, with no
    // source config: the snapshot (8) overrides the template default (10).
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      configValues: { pointsToWin: 8 },
      playerIds,
    });
    gameIds.push(game.id);

    expect(game.configValues).toEqual({ pointsToWin: 8 });

    const populated = await repo().getPopulated(game.id);
    expect(populated?.configValues).toEqual({ pointsToWin: 8 });
    expect(populated?.winThreshold).toBe(8);
  });

  it("the snapshot overrides the source config's value for the threshold", async () => {
    // configId's config has pointsToWin 10; the recap raised it to 15 here.
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      configValues: { pointsToWin: 15 },
      playerIds,
    });
    gameIds.push(game.id);

    const populated = await repo().getPopulated(game.id);
    expect(populated?.winThreshold).toBe(15);
  });

  it("resolves related entities and seat order in getPopulated", async () => {
    const created = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    gameIds.push(created.id);

    const populated = await repo().getPopulated(created.id);
    expect(populated?.boardgame.name).toBe("Catan");
    expect(populated?.config?.id).toBe(configId);
    expect(populated?.players.map(p => p.playerId)).toEqual(playerIds);
    expect(populated?.players.map(p => p.seatOrder)).toEqual([0, 1, 2]);
    expect(populated?.currentPlayer?.id).toBe(playerIds[0]);
    expect(populated?.turns).toEqual([]);
    // The turn schedule resolves from Catan's config template defaults.
    expect(populated?.turnSchedule).toEqual({
      baseS: 45,
      stepS: 5,
      maxS: 180,
    });
  });

  it("puts the table back in order, seat numbers and current player with it", async () => {
    const created = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    gameIds.push(created.id);

    // Two neighbours swapped: the naive update would collide on the seat each
    // is moving into, which is why the whole permutation goes down at once.
    const corrected = [playerIds[1], playerIds[0], playerIds[2]];
    await repo().setSeatOrder(created.id, corrected);

    const populated = await repo().getPopulated(created.id);
    expect(populated?.players.map(p => p.playerId)).toEqual(corrected);
    expect(populated?.players.map(p => p.seatOrder)).toEqual([0, 1, 2]);
    expect(populated?.currentPlayer?.id).toBe(playerIds[1]);
  });

  it("refuses a seating that doesn't name the whole table exactly once", async () => {
    const created = await repo().create({
      boardgameId: CATAN_ID,
      configId,
      playerIds,
    });
    gameIds.push(created.id);

    const partial = [playerIds[0], playerIds[1]];
    await expect(repo().setSeatOrder(created.id, partial)).rejects.toThrow(
      /Ordre des joueurs/,
    );

    const twice = [playerIds[0], playerIds[0], playerIds[1]];
    await expect(repo().setSeatOrder(created.id, twice)).rejects.toThrow(
      /Ordre des joueurs/,
    );

    const outsider = [playerIds[0], playerIds[1], crypto.randomUUID()];
    await expect(
      repo().setSeatOrder(created.id, outsider as PlayerId[]),
    ).rejects.toThrow(/Ordre des joueurs/);

    // Every refusal rolled back: the seating is untouched, nobody parked.
    const populated = await repo().getPopulated(created.id);
    expect(populated?.players.map(p => p.playerId)).toEqual(playerIds);
    expect(populated?.players.map(p => p.seatOrder)).toEqual([0, 1, 2]);
  });

  it("returns null from getPopulated for an unknown id", async () => {
    const missing = crypto.randomUUID() as GameId;

    expect(await repo().getPopulated(missing)).toBeNull();
  });

  it("throws on a real FK violation when a seated player is unknown", async () => {
    const admin = serviceClient();
    const before = new Set(
      ((await admin.from("games").select("id")).data ?? []).map(g => g.id),
    );

    // First player valid → the games insert succeeds; the second is unknown →
    // the game_players insert hits a genuine FK violation (no mock).
    const bad = crypto.randomUUID() as PlayerId;
    await expect(
      repo().create({
        boardgameId: CATAN_ID,
        configId: null,
        playerIds: [playerIds[0], bad],
      }),
    ).rejects.toThrow(/Ajout des joueurs/);

    // The games row was inserted before game_players failed — track the orphan
    // so afterAll cleans it up.
    const after = (await admin.from("games").select("id")).data ?? [];
    for (const g of after) {
      if (!before.has(g.id)) {
        gameIds.push(g.id as GameId);
      }
    }
  });
});

describe("games adapter — turn rotation & time logging", () => {
  it("records each turn and rotates players, incrementing the round on wrap", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // p0: 30s active, 2 pauses/18s, 7s over the allotted time
    await repo().advanceTurn(game.id, 30, 2, 18, 7);
    let p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(2);
    expect(p?.round).toBe(1);
    expect(p?.currentPlayer?.id).toBe(playerIds[1]);
    expect(p?.turns).toHaveLength(1);
    expect(p?.turns[0].playerId).toBe(playerIds[0]);
    // A lap-based game has no generation to file its turns under.
    expect(p?.turns[0].stage).toBeNull();
    expect(p?.stage).toBe(1);
    expect(p?.stagePasses).toEqual([]);
    expect(p?.turns[0].durationS).toBe(30);
    expect(p?.turns[0].pauseCount).toBe(2);
    expect(p?.turns[0].pauseDurationS).toBe(18);
    expect(p?.turns[0].overtimeS).toBe(7);

    await repo().advanceTurn(game.id, 12, 0, 0, 0); // p1 -> p2
    await repo().advanceTurn(game.id, 5, 0, 0, 0); // p2 -> wraps to p0, round 2
    p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(4);
    expect(p?.round).toBe(2);
    expect(p?.currentPlayer?.id).toBe(playerIds[0]);
    expect(p?.turns).toHaveLength(3);
    // Per-player active time aggregates by summing durations.
    const total = p?.turns.reduce((s, t) => s + t.durationS, 0);
    expect(total).toBe(47);
  });

  it("records a simultaneous round with no owner and who we waited on", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // Simultaneous: one shared turn advances the whole round, tagged with the
    // player the table waited on (no per-player owner).
    await repo().advanceTurn(game.id, 40, 0, 0, 0, {
      turnMode: "simultaneous",
      blockedById: playerIds[1],
      waitedSeconds: 12,
    });
    let p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(2);
    expect(p?.round).toBe(2); // a round is one turn, so it advances every turn
    expect(p?.currentPlayer).toBeNull();
    expect(p?.turns).toHaveLength(1);
    expect(p?.turns[0].playerId).toBeNull();
    expect(p?.turns[0].blockedById).toBe(playerIds[1]);
    expect(p?.turns[0].waitedS).toBe(12);
    expect(p?.turns[0].durationS).toBe(40);

    // A round nobody was flagged on records a null blocker and no wait time.
    await repo().advanceTurn(game.id, 20, 0, 0, 0, {
      turnMode: "simultaneous",
      blockedById: null,
    });
    p = await repo().getPopulated(game.id);
    expect(p?.round).toBe(3);
    expect(p?.turns).toHaveLength(2);
    expect(p?.turns[1].blockedById).toBeNull();
    expect(p?.turns[1].waitedS).toBe(0);

    // Flagged but no wait time provided → defaults to 0.
    await repo().advanceTurn(game.id, 15, 0, 0, 0, {
      turnMode: "simultaneous",
      blockedById: playerIds[2],
    });
    p = await repo().getPopulated(game.id);
    expect(p?.turns[2].blockedById).toBe(playerIds[2]);
    expect(p?.turns[2].waitedS).toBe(0);
  });

  it("logs dice rolls and returns them in draw order", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().addDiceRoll(game.id, tap(7));
    await repo().addDiceRoll(game.id, tap(11));
    await repo().addDiceRoll(game.id, tap(7));

    const p = await repo().getPopulated(game.id);

    expect(p?.diceRolls.map(d => d.value)).toEqual([7, 11, 7]);
    expect(p?.diceRolls.every(d => typeof d.at === "string")).toBe(true);
  });
});

describe("games adapter — correcting a finished party's time", () => {
  async function finishedWithTurns() {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);
    await repo().advanceTurn(game.id, 30, 0, 0, 0);
    await repo().advanceTurn(game.id, 3000, 1, 10, 2900);
    await repo().end(game.id, [playerIds[0]]);

    return game.id;
  }

  it("rewrites the turns, phase rows and dates given, and only those", async () => {
    const id = await finishedWithTurns();
    // No phase on Catan: a row written by hand stands for a phased game's.
    await serviceClient()
      .from("game_phases")
      .insert({ game_id: id, stage: 1, phase_key: "draft", duration_s: 90 });
    const before = await repo().getPopulated(id);
    const long = before?.turns[1];

    await repo().correctTime(id, {
      turns: [{ id: long?.id as GameTurnId, durationS: 100, overtimeS: 0 }],
      phases: [{ stage: 1, phaseKey: "draft", durationS: 45 }],
      dates: {
        startedAt: "2026-12-01T19:00:00.000Z",
        playStartedAt: "2026-12-01T19:05:00.000Z",
        endedAt: "2026-12-01T21:00:00.000Z",
      },
    });

    const after = await repo().getPopulated(id);
    expect(after?.turns.map(t => [t.durationS, t.overtimeS])).toEqual([
      [30, 0],
      [100, 0],
    ]);
    // The pauses were not part of the slip: they stay as recorded.
    expect(after?.turns[1].pauseDurationS).toBe(10);
    expect(after?.phaseTimes).toEqual([
      expect.objectContaining({ stage: 1, phaseKey: "draft", durationS: 45 }),
    ]);
    expect(new Date(after?.startedAt ?? "").toISOString()).toBe(
      "2026-12-01T19:00:00.000Z",
    );
    expect(new Date(after?.playStartedAt ?? "").toISOString()).toBe(
      "2026-12-01T19:05:00.000Z",
    );
    expect(new Date(after?.endedAt ?? "").toISOString()).toBe(
      "2026-12-01T21:00:00.000Z",
    );
    expect(after?.status).toBe("ended");
  });

  it("leaves the dates alone when none are given", async () => {
    const id = await finishedWithTurns();
    const before = await repo().getPopulated(id);

    await repo().correctTime(id, {
      turns: [
        { id: before?.turns[0].id as GameTurnId, durationS: 40, overtimeS: 0 },
      ],
      phases: [],
      dates: null,
    });

    const after = await repo().getPopulated(id);
    expect(after?.turns[0].durationS).toBe(40);
    expect(after?.startedAt).toBe(before?.startedAt);
    expect(after?.endedAt).toBe(before?.endedAt);
  });

  it("writes nothing when one row cannot be written", async () => {
    const id = await finishedWithTurns();
    const before = await repo().getPopulated(id);

    // The first turn is fine; the phase row does not exist — all or nothing.
    await expect(
      repo().correctTime(id, {
        turns: [
          { id: before?.turns[0].id as GameTurnId, durationS: 1, overtimeS: 0 },
        ],
        phases: [{ stage: 1, phaseKey: "absent", durationS: 5 }],
        dates: null,
      }),
    ).rejects.toThrow("Correction du temps de la partie");

    const after = await repo().getPopulated(id);
    expect(after?.turns.map(t => t.durationS)).toEqual([30, 3000]);
  });

  it("refuses a party still being played", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);
    await repo().advanceTurn(game.id, 30, 0, 0, 0);
    const live = await repo().getPopulated(game.id);

    await expect(
      repo().correctTime(game.id, {
        turns: [
          { id: live?.turns[0].id as GameTurnId, durationS: 1, overtimeS: 0 },
        ],
        phases: [],
        dates: null,
      }),
    ).rejects.toThrow("Correction du temps de la partie");
  });
});

describe("games adapter — generations (Terraforming Mars)", () => {
  let marsId: BoardgameId;

  beforeAll(async () => {
    const { data } = await serviceClient()
      .from("boardgames")
      .select("id, stages")
      .eq("name", "Terraforming Mars")
      .single();

    marsId = data?.id as BoardgameId;
    // The seeded game must actually declare generations, or every assertion
    // below would silently fall back to lap rotation.
    expect(data?.stages).toEqual({ label: "Génération", advance: "pass" });
  });

  it("rotates only between the players still in, and opens the next generation on the marker", async () => {
    const game = await repo().create({
      boardgameId: marsId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    const play = (passing = false) => {
      return repo().advanceTurn(game.id, 10, 0, 0, 0, {
        advance: "pass",
        passing,
      });
    };

    // p0 plays on, then p1 passes: the table hands over to p2 and p1 is out
    // for the rest of the generation.
    await play();
    await play(true);
    let p = await repo().getPopulated(game.id);
    expect(p?.currentPlayer?.id).toBe(playerIds[2]);
    expect(p?.stage).toBe(1);
    expect(p?.stagePasses).toEqual([{ playerId: playerIds[1], stage: 1 }]);

    // p2 plays: the rotation skips p1 and comes back to p0.
    await play();
    p = await repo().getPopulated(game.id);
    expect(p?.currentPlayer?.id).toBe(playerIds[0]);

    // p0 passes, then p2 — the last one in, which ends the generation. The
    // next one opens on the moved first-player marker (seat 1) with everybody
    // back in, and the round follows the generation.
    await play(true);
    p = await repo().getPopulated(game.id);
    expect(p?.currentPlayer?.id).toBe(playerIds[2]);

    await play(true);
    p = await repo().getPopulated(game.id);
    expect(p?.stage).toBe(2);
    expect(p?.round).toBe(2);
    expect(p?.currentPlayer?.id).toBe(playerIds[1]);
    expect(p?.stagePasses).toHaveLength(3);

    // Every turn is filed under the generation it was played in, which is what
    // the per-player turn counts are read from.
    expect(p?.turns).toHaveLength(5);
    expect(p?.turns.every(t => t.stage === 1)).toBe(true);

    await play();
    p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(7);
    expect(p?.turns.filter(t => t.stage === 2)).toHaveLength(1);
    expect(p?.currentPlayer?.id).toBe(playerIds[2]);
  });

  it("hands a mistaken pass back, and refuses once the generation has closed", async () => {
    const game = await repo().create({
      boardgameId: marsId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    const play = (passing = false) =>
      repo().advanceTurn(game.id, 10, 0, 0, 0, { advance: "pass", passing });

    // p0 plays 30 s, then p1 passes by mistake: back to p1, in again.
    await repo().advanceTurn(game.id, 30, 0, 0, 0, { advance: "pass" });
    await play(true);
    // A phone still showing an older turn hands nothing back.
    expect(await repo().undoTurn(game.id, 2)).toBeNull();
    expect(await repo().undoTurn(game.id, 3)).toBe(10);
    let p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(2);
    expect(p?.currentPlayer?.id).toBe(playerIds[1]);
    expect(p?.stagePasses).toEqual([]);
    expect(p?.turns.map(t => t.turnNo)).toEqual([1]);

    // Once more: p0's own turn comes back, with its 30 s.
    expect(await repo().undoTurn(game.id, 2)).toBe(30);
    p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(1);
    expect(p?.currentPlayer?.id).toBe(playerIds[0]);
    // …and nothing before the first turn.
    expect(await repo().undoTurn(game.id, 1)).toBeNull();

    // Everybody passes: the generation rolls over and stays closed.
    await play(true);
    await play(true);
    await play(true);
    p = await repo().getPopulated(game.id);
    expect(p?.stage).toBe(2);
    expect(await repo().undoTurn(game.id, p?.turn ?? 0)).toBeNull();
    expect((await repo().getPopulated(game.id))?.turn).toBe(p?.turn);
  });

  it("walks back only once when two phones press together", async () => {
    const game = await repo().create({
      boardgameId: marsId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().advanceTurn(game.id, 10, 0, 0, 0, { advance: "pass" });
    await repo().advanceTurn(game.id, 10, 0, 0, 0, { advance: "pass" });

    const results = await Promise.all([
      repo().undoTurn(game.id, 3),
      repo().undoTurn(game.id, 3),
    ]);
    const p = await repo().getPopulated(game.id);

    expect(results.filter(r => r !== null)).toHaveLength(1);
    expect(p?.turn).toBe(2);
    expect(p?.turns).toHaveLength(1);
  });

  it("hands a lap-game turn back across the lap, with its round", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // Three seats: the third turn closes the lap and opens round 2 on p0.
    for (const s of [10, 20, 30]) {
      await repo().advanceTurn(game.id, s, 0, 0, 0);
    }
    let p = await repo().getPopulated(game.id);
    expect(p?.round).toBe(2);

    expect(await repo().undoTurn(game.id, 4)).toBe(30);
    p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(3);
    expect(p?.round).toBe(1);
    expect(p?.currentPlayer?.id).toBe(playerIds[2]);
  });

  it("hands nothing back while another phone counts the points", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().advanceTurn(game.id, 10, 0, 0, 0);
    // One phone throughout: the lock is held by its device.
    const counting = repo();
    await counting.claimScoring(game.id);

    // The sheet froze the clock on this turn and will close the game on it.
    expect(await repo().undoTurn(game.id, 2)).toBeNull();
    const p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(2);
    expect(p?.turns).toHaveLength(1);

    await counting.releaseScoring(game.id);
    expect(await repo().undoTurn(game.id, 2)).toBe(10);
  });

  it("refuses a turn ended from a game stepped back meanwhile", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().advanceTurn(game.id, 10, 0, 0, 0);
    await repo().advanceTurn(game.id, 10, 0, 0, 0);
    expect(await repo().undoTurn(game.id, 3)).toBe(10);

    // A phone still showing turn 3 ends it: refused, nothing written.
    await expect(
      repo().advanceTurn(game.id, 99, 0, 0, 0, {
        shown: { turn: 3, stage: 1, phase: 0, playerId: playerIds[2] ?? null },
      }),
    ).rejects.toBeInstanceOf(TurnMovedError);

    // A phone that read turn 3 before the step back logs it under that
    // number: refused, and the game stays on turn 2.
    const stale = await authedClient(user.accessToken)
      .from("game_turns")
      .insert({
        game_id: game.id,
        player_id: playerIds[1],
        round: 1,
        turn_no: 3,
        duration_s: 10,
      });

    expect(stale.error?.code).toBe("BMTRN");
    const p = await repo().getPopulated(game.id);
    expect(p?.turn).toBe(2);
    expect(p?.turns.map(t => t.turnNo)).toEqual([1]);

    // A phone that shows the turn on ends it.
    await repo().advanceTurn(game.id, 15, 0, 0, 0, {
      shown: { turn: 2, stage: 1, phase: 0, playerId: playerIds[1] ?? null },
    });
    expect((await repo().getPopulated(game.id))?.turn).toBe(3);
  });

  it("plays a generation as its phases, and rolls over on the last one", async () => {
    const game = await repo().create({
      boardgameId: marsId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // Découverte: nobody has a turn in it, so the table closes it itself and
    // the stopwatch it ran is banked against the generation.
    await repo().endPhase(game.id, {
      phaseKey: "discovery",
      durationS: 95,
      next: { index: 1, stageEnds: false },
    });

    let p = await repo().getPopulated(game.id);

    expect(p?.phase).toBe(1);
    expect(p?.stage).toBe(1);
    expect(p?.phaseTimes).toEqual([
      { stage: 1, phaseKey: "discovery", durationS: 95, laps: null },
    ]);

    // Everybody passes. On a game played in phases that ends the *phase*, not
    // the generation: the production still has to be resolved, and nobody is
    // up while it is.
    const pass = (pauseS = 0) => {
      return repo().advanceTurn(game.id, 10, pauseS > 0 ? 1 : 0, pauseS, 0, {
        advance: "pass",
        passing: true,
        phaseOut: { index: 2, stageEnds: false },
        phaseKey: "projects",
      });
    };

    await pass();
    await pass(5);
    await pass();

    p = await repo().getPopulated(game.id);

    expect(p?.stage).toBe(1);
    expect(p?.phase).toBe(2);
    expect(p?.currentPlayer).toBeNull();

    // Nobody presses « Phase terminée » on the phase played in turns, so the
    // turns running out is what banks it — with the pause taken during them,
    // since the table was still in the phase while it was on hold.
    expect(
      p?.phaseTimes.find(t => t.stage === 1 && t.phaseKey === "projects"),
    ).toEqual({
      stage: 1,
      phaseKey: "projects",
      durationS: 35,
      laps: null,
    });

    // The last phase closing is the generation ending: everybody comes back in
    // and the first-player marker has moved on.
    await repo().endPhase(game.id, {
      phaseKey: "production",
      durationS: 40,
      next: { index: 0, stageEnds: true },
    });

    p = await repo().getPopulated(game.id);

    expect(p?.stage).toBe(2);
    expect(p?.round).toBe(2);
    expect(p?.phase).toBe(0);
    expect(p?.currentPlayer?.id).toBe(playerIds[1]);

    // A phase closed a shade too early and picked up again ends the generation
    // with one honest total, not two half-truths.
    await repo().endPhase(game.id, {
      phaseKey: "discovery",
      durationS: 30,
      next: { index: 1, stageEnds: false },
    });
    await repo().endPhase(game.id, {
      phaseKey: "discovery",
      durationS: 12,
      next: { index: 1, stageEnds: false },
    });

    p = await repo().getPopulated(game.id);

    const timeOf = (stage: number, key: string) => {
      return p?.phaseTimes.find(t => t.stage === stage && t.phaseKey === key)
        ?.durationS;
    };

    expect(p?.phaseTimes.map(t => t.stage)).toEqual([1, 1, 1, 2]);
    expect(timeOf(1, "discovery")).toBe(95);
    expect(timeOf(1, "production")).toBe(40);
    expect(timeOf(2, "discovery")).toBe(42);

    // Once the party is over the stats page reads the very same rows: without
    // them « Temps par phase » would be empty on every game ever played.
    await repo().end(game.id, [playerIds[0]]);

    const record = (await repo().listStats()).find(r => r.gameId === game.id);

    expect(record?.phaseTimes).toHaveLength(4);
    expect(record?.phaseTimes).toContainEqual({
      stage: 1,
      phaseKey: "discovery",
      durationS: 95,
      laps: null,
    });
  });

  it("hands milestones out one claimer at a time, stamped with the generation", async () => {
    const game = await repo().create({
      boardgameId: marsId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().claimMilestone(game.id, playerIds[0], "terraformeur");

    let p = await repo().getPopulated(game.id);

    expect(p?.milestoneClaims).toEqual([
      { playerId: playerIds[0], milestoneKey: "terraformeur", stage: 1 },
    ]);

    // Two phones tapping at the same moment: only the first one may win, and
    // the second is told so rather than quietly overwriting the claimer.
    await expect(
      repo().claimMilestone(game.id, playerIds[1], "terraformeur"),
    ).rejects.toThrow(AlreadyClaimedError);

    // Anything else the database refuses stays a plain failure: only a taken
    // milestone is worth telling the table about specifically.
    const ghost = "00000000-0000-0000-0000-000000000000" as PlayerId;

    await expect(
      repo().claimMilestone(game.id, ghost, "maire"),
    ).rejects.not.toThrow(AlreadyClaimedError);

    // The generation the claim is stamped with is the one it was taken in.
    await repo().advanceTurn(game.id, 10, 0, 0, 0, {
      advance: "pass",
      passing: true,
    });
    await repo().advanceTurn(game.id, 10, 0, 0, 0, {
      advance: "pass",
      passing: true,
    });
    await repo().advanceTurn(game.id, 10, 0, 0, 0, {
      advance: "pass",
      passing: true,
    });
    await repo().claimMilestone(game.id, playerIds[1], "maire");

    p = await repo().getPopulated(game.id);

    expect(p?.stage).toBe(2);
    expect(p?.milestoneClaims.map(c => c.stage)).toEqual([1, 2]);

    // Given to the wrong player, it goes back and can be handed over again.
    await repo().releaseMilestone(game.id, "terraformeur");
    await repo().claimMilestone(game.id, playerIds[2], "terraformeur");

    p = await repo().getPopulated(game.id);

    expect(p?.milestoneClaims).toHaveLength(2);
    expect(
      p?.milestoneClaims.find(c => c.milestoneKey === "terraformeur")?.playerId,
    ).toBe(playerIds[2]);
  });
});

describe("games adapter — one generation for the whole game (Everdell)", () => {
  let everdellId: BoardgameId;

  beforeAll(async () => {
    const { data } = await serviceClient()
      .from("boardgames")
      .select("id, stages")
      .eq("name", "Everdell")
      .single();

    everdellId = data?.id as BoardgameId;
    expect(data?.stages).toEqual({
      label: "Tour",
      advance: "pass",
      single: true,
      seasons: ["Hiver", "Printemps", "Été", "Automne"],
    });
  });

  it("takes a passed player out for good, each counting their own turns", async () => {
    const game = await repo().create({
      boardgameId: everdellId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    const play = (passing = false) => {
      return repo().advanceTurn(game.id, 10, 0, 0, 0, {
        advance: "pass",
        passing,
        single: true,
      });
    };

    // A lap: p0, p1, p2 each take their first turn; p0 is up for their second.
    await play();
    await play();
    await play();
    let p = await repo().getPopulated(game.id);
    expect(p?.currentPlayer?.id).toBe(playerIds[0]);
    expect(p?.round).toBe(2);

    // p0 plays, p1 passes in autumn: p2 is up for their second turn.
    await play();
    await play(true);
    p = await repo().getPopulated(game.id);
    expect(p?.currentPlayer?.id).toBe(playerIds[2]);
    expect(p?.round).toBe(2);

    // p2 plays, and the table skips p1 for good: p0 takes their third turn
    // while p2 has only had two — the rounds are each player's own.
    await play();
    p = await repo().getPopulated(game.id);
    expect(p?.currentPlayer?.id).toBe(playerIds[0]);
    expect(p?.round).toBe(3);
    expect(p?.stage).toBe(1);
    expect(p?.turns.map(t => [t.playerId, t.round])).toEqual([
      [playerIds[0], 1],
      [playerIds[1], 1],
      [playerIds[2], 1],
      [playerIds[0], 2],
      [playerIds[1], 2],
      [playerIds[2], 2],
    ]);
  });

  // The phone stops the game on the last pass itself; one behind the game
  // passes the last player instead, and the game is stopped all the same.
  it("stops the game on the last pass, with no second generation", async () => {
    const game = await repo().create({
      boardgameId: everdellId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    for (let seat = 0; seat < playerIds.length; seat++) {
      await repo().advanceTurn(game.id, 10, 0, 0, 0, {
        advance: "pass",
        passing: true,
        single: true,
      });
    }

    const p = await repo().getPopulated(game.id);
    expect(p?.status).toBe("scoring");
    expect(p?.stage).toBe(1);
    // The last player stays up, their turn the one closing the game — ready
    // for « Reprendre » to hand it back.
    expect(p?.currentPlayer?.id).toBe(playerIds[2]);
    expect(p?.turns.map(t => t.playerId)).toEqual(playerIds);
    expect(p?.stagePasses.map(s => s.playerId)).toEqual(playerIds.slice(0, 2));

    // Taken back: the last one in is up again, still in.
    await repo().resume(game.id);
    const back = await repo().getPopulated(game.id);
    expect(back?.status).toBe("ongoing");
    expect(back?.currentPlayer?.id).toBe(playerIds[2]);
    expect(back?.turns).toHaveLength(2);
  });

  it("refuses the last pass of a game another phone has stopped", async () => {
    const game = await repo().create({
      boardgameId: everdellId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    const pass = () => {
      return repo().advanceTurn(game.id, 10, 0, 0, 0, {
        advance: "pass",
        passing: true,
        single: true,
      });
    };

    await pass();
    await pass();
    await repo().stop(game.id, null);

    await expect(pass()).rejects.toBeInstanceOf(TurnMovedError);
  });
});

describe("games adapter — calendar of manches (Wingspan)", () => {
  let wingspanId: BoardgameId;

  beforeAll(async () => {
    const { data } = await serviceClient()
      .from("boardgames")
      .select("id, stages")
      .eq("name", "Wingspan")
      .single();

    wingspanId = data?.id as BoardgameId;
    // Without a schedule the rotation would silently fall back to plain laps.
    expect((data?.stages as { advance?: string })?.advance).toBe("schedule");
  });

  it("lays out the calendar, turns through it, and records each manche's goal", async () => {
    // One lap per manche: the point is the hand-over, not the length.
    const game = await repo().create({
      boardgameId: wingspanId,
      configId: null,
      playerIds,
      stages: [
        {
          stage: 1,
          goalKey: "eggsInHabitat",
          goalParams: { habitat: "sea" },
          turns: 1,
        },
        {
          stage: 2,
          goalKey: "birdsInHabitat",
          goalParams: { habitat: "forest" },
          turns: 1,
        },
      ],
    });
    gameIds.push(game.id);

    let p = await repo().getPopulated(game.id);

    expect(p?.stages).toEqual([
      {
        stage: 1,
        goalKey: "eggsInHabitat",
        goalParams: { habitat: "sea" },
        turns: 1,
      },
      {
        stage: 2,
        goalKey: "birdsInHabitat",
        goalParams: { habitat: "forest" },
        turns: 1,
      },
    ]);

    // The manche's goal is scored while the birds are still on the table.
    await repo().setStageScores(game.id, 1, [
      { playerId: playerIds[0], points: 4 },
      { playerId: playerIds[1], points: 2 },
      { playerId: playerIds[2], points: 0 },
    ]);
    // Misheard, then corrected: the same player never holds two rows.
    await repo().setStageScores(game.id, 1, [
      { playerId: playerIds[0], points: 5 },
      { playerId: playerIds[1], points: 2 },
      { playerId: playerIds[2], points: 0 },
    ]);

    const play = () => {
      return repo().advanceTurn(game.id, 10, 0, 0, 0, { advance: "schedule" });
    };

    await play();
    await play();
    await play();
    p = await repo().getPopulated(game.id);

    // The lap is over, so manche 2 opens — on the moved first-player marker.
    expect(p?.stage).toBe(2);
    expect(p?.turn).toBe(4);
    expect(p?.currentPlayer?.id).toBe(playerIds[1]);
    expect(p?.stageScores).toHaveLength(3);
    expect(p?.stageScores.find(s => s.playerId === playerIds[0])?.points).toBe(
      5,
    );

    await repo().setStageScores(game.id, 2, [
      { playerId: playerIds[0], points: 1 },
      { playerId: playerIds[1], points: 3 },
      { playerId: playerIds[2], points: 6 },
    ]);
    await repo().end(game.id, [playerIds[2]]);

    // What the stats read back: each manche with its tile and its points.
    const stats = await repo().listStats();
    const record = stats.find(s => s.gameId === game.id);

    expect(record?.stageGoals?.map(g => g.goalKey)).toEqual([
      "eggsInHabitat",
      "birdsInHabitat",
    ]);
    expect(record?.stageGoals?.[0].goalParams).toEqual({ habitat: "sea" });
    expect(record?.stageGoals?.[1].points).toHaveLength(3);
  });
});

describe("games adapter — manches closed by hand (Odin)", () => {
  let odinId: BoardgameId;

  beforeAll(async () => {
    const { data } = await serviceClient()
      .from("boardgames")
      .select("id, stages, scoring")
      .eq("name", "Odin")
      .single();

    odinId = data?.id as BoardgameId;
    // A by-hand game has no schedule at all: the table says when a manche ends,
    // and a manche can't cost more than the nine cards you were dealt.
    expect(data?.stages).toMatchObject({ advance: "manual", maxPoints: 9 });

    // The one game where stopping and winning part ways: 15 points end it, and
    // the smallest total takes it.
    expect(data?.scoring).toMatchObject({
      stopCondition: { type: "scoreTarget", field: "pointsToEnd" },
      winCondition: { type: "lowest" },
    });
  });

  it("opens the next manche without recording a turn, and totals the manches", async () => {
    const game = await repo().create({
      boardgameId: odinId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // Manche 1: one player empties his hand (0), the others keep their cards.
    await repo().setStageScores(game.id, 1, [
      { playerId: playerIds[0], points: 0 },
      { playerId: playerIds[1], points: 7 },
      { playerId: playerIds[2], points: 4 },
    ]);
    await repo().advanceStage(game.id, 1);

    let p = await repo().getPopulated(game.id);

    // Nothing was timed, so the three counters move together and no turn was
    // written down — a « tour 1 » stuck behind « manche 2 » would read as a bug.
    expect(p?.stage).toBe(2);
    expect(p?.turn).toBe(2);
    expect(p?.round).toBe(2);
    expect(p?.turns).toHaveLength(0);

    await repo().setStageScores(game.id, 2, [
      { playerId: playerIds[0], points: 9 },
      { playerId: playerIds[1], points: 0 },
      { playerId: playerIds[2], points: 3 },
    ]);
    await repo().advanceStage(game.id, 2);

    p = await repo().getPopulated(game.id);

    expect(p?.stage).toBe(3);
    expect(p?.stageScores).toHaveLength(6);

    // Totals: p0 = 9, p1 = 7, p2 = 7 — the smallest total takes the game, and
    // two of them are level, which the shared-victory rule settles.
    await repo().end(game.id, [playerIds[1], playerIds[2]]);

    p = await repo().getPopulated(game.id);

    expect(p?.status).toBe("ended");

    // Such a game lays no tile, so it has no `game_stages` row and its manches
    // are invisible to `stageGoals`. The stats read them raw instead — without
    // them the end-of-game panel has nothing at all to show.
    const record = (await repo().listStats()).find(r => r.gameId === game.id);

    expect(record?.stageGoals).toEqual([]);
    expect(record?.stageScores).toHaveLength(6);
    expect(record?.stageScores?.[0]?.stage).toBe(1);
    expect(record?.stageScores).toContainEqual({
      stage: 2,
      playerId: playerIds[0],
      points: 9,
      cleared: false,
      hedged: false,
    });
  });
});

describe("games adapter — a ladder climbed manche by manche (Phase 10)", () => {
  let phase10Id: BoardgameId;

  beforeAll(async () => {
    const { data } = await serviceClient()
      .from("boardgames")
      .select("id, stages, phases, scoring")
      .eq("name", "Phase 10")
      .single();

    phase10Id = data?.id as BoardgameId;
    // The ten phases are the ladder; the one phase of a manche only carries
    // the table stopwatch.
    expect(data?.stages).toMatchObject({
      advance: "manual",
      pointsStep: 5,
      // Ten cards at most in hand: eight Wild at 20 and two Skip at 15.
      maxPoints: 190,
      // Ten cards still in hand without the phase down: 50 at the least.
      ladder: { label: "Phase", fixedKey: "fixedStages", unclearedMin: 50 },
    });
    expect(
      (data?.stages as { ladder: { steps: string[] } } | undefined)?.ladder
        .steps,
    ).toHaveLength(10);
    expect(data?.phases).toEqual([
      {
        key: "manche",
        label: "Manche",
        mode: "simultaneous",
        clock: "stopwatch",
      },
    ]);
    expect(data?.scoring).toMatchObject({
      winCondition: { type: "lowest" },
      trackRecords: false,
      extraRecords: ["heaviestStage", "lowestWin"],
    });
  });

  it("keeps who laid his phase down, and banks the manche's time and laps", async () => {
    const game = await repo().create({
      boardgameId: phase10Id,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().setStageScores(game.id, 1, [
      { playerId: playerIds[0], points: 0, cleared: true },
      { playerId: playerIds[1], points: 25, cleared: true },
      { playerId: playerIds[2], points: 40 },
    ]);
    // The laps are tapped as they go, then the manche's time is banked: one
    // write must not wipe the other.
    await repo().setPhaseLaps(game.id, 1, "manche", 2);
    await repo().endPhase(game.id, {
      phaseKey: "manche",
      durationS: 300,
      next: { index: 0, stageEnds: false },
    });
    await repo().setPhaseLaps(game.id, 1, "manche", 3);
    await repo().advanceStage(game.id, 1);

    const p = await repo().getPopulated(game.id);

    expect(p?.ladderFixed).toBe(false);
    expect(p?.stage).toBe(2);
    expect(p?.phaseTimes).toEqual([
      { stage: 1, phaseKey: "manche", durationS: 300, laps: 3 },
    ]);
    expect(p?.stageScores.map(s => [s.playerId, s.cleared]).sort()).toEqual(
      [
        [playerIds[0], true],
        [playerIds[1], true],
        [playerIds[2], false],
      ].sort(),
    );

    await repo().end(game.id, [playerIds[0]]);

    const record = (await repo().listStats()).find(r => r.gameId === game.id);

    expect(record?.ladderFixed).toBe(false);
    expect(record?.stageScores).toContainEqual({
      stage: 1,
      playerId: playerIds[1],
      points: 25,
      cleared: true,
      hedged: false,
    });
  });

  it("reads the variant off the configuration the party was launched with", async () => {
    const game = await repo().create({
      boardgameId: phase10Id,
      configId: null,
      configValues: { fixedStages: true },
      playerIds,
    });
    gameIds.push(game.id);

    expect((await repo().getPopulated(game.id))?.ladderFixed).toBe(true);
  });
});

describe("games adapter — bets written down donne by donne (Luz)", () => {
  let luzId: BoardgameId;

  beforeAll(async () => {
    const { data } = await serviceClient()
      .from("boardgames")
      .select("id, min_players, max_players, stages, phases, scoring")
      .eq("name", "Luz")
      .single();

    luzId = data?.id as BoardgameId;
    // Four donnes, a won bet paying 10 × the donne (5 × with the token), a
    // miss 5 per trick off, ten tricks a donne.
    expect([data?.min_players, data?.max_players]).toEqual([3, 5]);
    expect(data?.stages).toEqual({
      label: "Donne",
      advance: "manual",
      count: 4,
      bet: {
        win: 10,
        hedgedWin: 5,
        missPerTrick: 5,
        tricks: 10,
        hedgeLabel: "Jeton Sécurité",
      },
    });
    expect(data?.phases).toEqual([
      {
        key: "deal",
        label: "Distribution",
        mode: "sequential",
        clock: "stopwatch",
      },
      { key: "bet", label: "Pari", mode: "sequential", clock: "stopwatch" },
      { key: "tricks", label: "Plis", mode: "sequential", clock: "stopwatch" },
    ]);
    expect(data?.scoring).toMatchObject({
      winCondition: { type: "highest" },
      allowNegative: true,
      extraRecords: ["worstStage", "betsWon", "betStreak"],
    });
    expect(
      (
        data?.scoring as { tieBreak: Array<{ source: string }> } | undefined
      )?.tieBreak.map(rule => rule.source),
    ).toEqual(["lastStage", "ask"]);
  });

  it("keeps who took the safety token, in play and typed in afterwards", async () => {
    const game = await repo().create({
      boardgameId: luzId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().setStageScores(game.id, 1, [
      { playerId: playerIds[0], points: 5, hedged: true },
      { playerId: playerIds[1], points: 10 },
      { playerId: playerIds[2], points: -15 },
    ]);

    const p = await repo().getPopulated(game.id);

    expect(p?.stageScores.map(s => [s.playerId, s.hedged]).sort()).toEqual(
      [
        [playerIds[0], true],
        [playerIds[1], false],
        [playerIds[2], false],
      ].sort(),
    );

    const finished = await repo().createFinished({
      boardgameId: luzId,
      endedAt: new Date().toISOString(),
      winnerIds: [playerIds[1]],
      players: playerIds.map((playerId, seatOrder) => ({
        playerId,
        seatOrder,
        score: seatOrder === 1 ? 10 : -5,
        breakdown: null,
      })),
      extensionIds: [],
      scenarioByExtension: {},
      stages: [],
      stageScores: [
        { stage: 1, playerId: playerIds[0], points: -5, hedged: true },
        { stage: 1, playerId: playerIds[1], points: 10 },
        { stage: 1, playerId: playerIds[2], points: -5 },
      ],
    });
    gameIds.push(finished.id);

    const record = (await repo().listStats()).find(
      r => r.gameId === finished.id,
    );

    expect(record?.stageScores).toContainEqual({
      stage: 1,
      playerId: playerIds[0],
      points: -5,
      cleared: false,
      hedged: true,
    });
  });
});

describe("games adapter — parties played in teams", () => {
  let table: PlayerId[];

  beforeAll(async () => {
    const { data } = await serviceClient()
      .from("players")
      .insert({ name: `P-quatre-${Date.now().toString(36)}` })
      .select("id")
      .single();
    fourthId = data?.id as PlayerId;
    table = [...playerIds, fourthId];
  });

  it("creates a teams game with one team per seat", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds: table,
      teams: [1, 2, 1, 2],
    });
    gameIds.push(game.id);

    expect(game.mode).toBe("teams");

    const populated = await repo().getPopulated(game.id);

    expect(populated?.mode).toBe("teams");
    expect(populated?.players.map(p => [p.playerId, p.team])).toEqual([
      [table[0], 1],
      [table[1], 2],
      [table[2], 1],
      [table[3], 2],
    ]);

    const listed = (await repo().list()).find(g => g.id === game.id);

    expect(listed?.players.map(p => p.team)).toEqual([1, 2, 1, 2]);
  });

  it("creates a classic game, every seat on no team, when none is given", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds: table,
    });
    gameIds.push(game.id);

    expect(game.mode).toBe("classic");
    const populated = await repo().getPopulated(game.id);

    expect(populated?.players.map(p => p.team)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("records a teams game typed in afterwards, and hands it to the stats as such", async () => {
    const finished = await repo().createFinished({
      boardgameId: CATAN_ID,
      endedAt: new Date().toISOString(),
      winnerIds: [table[0], table[2]],
      players: table.map((playerId, seatOrder) => ({
        playerId,
        seatOrder,
        score: 10 - seatOrder,
        breakdown: null,
      })),
      teams: [1, 2, 1, 2],
    });
    gameIds.push(finished.id);

    expect(finished.mode).toBe("teams");
    const populated = await repo().getPopulated(finished.id);

    expect(populated?.players.map(p => p.team)).toEqual([1, 2, 1, 2]);
    // A whole team wins together: that is no ex æquo to break.
    expect(populated?.tieBreak).toBeNull();

    const record = (await repo().listStats()).find(
      r => r.gameId === finished.id,
    );

    expect(record?.mode).toBe("teams");
    expect(
      [...(record?.players ?? [])]
        .sort((a, b) => a.seatOrder - b.seatOrder)
        .map(p => p.team),
    ).toEqual([1, 2, 1, 2]);
  });

  it("leaves no game behind when the seats of a teams game are refused", async () => {
    const admin = serviceClient();
    const before = new Set(
      ((await admin.from("games").select("id")).data ?? []).map(g => g.id),
    );
    // A seat without a team in a teams game: the database refuses the seats.
    const refused = [1, 2, 1, null] as unknown as number[];

    await expect(
      repo().create({
        boardgameId: CATAN_ID,
        configId: null,
        playerIds: table,
        teams: refused,
      }),
    ).rejects.toThrow(/Ajout des joueurs: team mode/);
    await expect(
      repo().createFinished({
        boardgameId: CATAN_ID,
        endedAt: new Date().toISOString(),
        winnerIds: [table[0], table[2]],
        players: table.map((playerId, seatOrder) => ({
          playerId,
          seatOrder,
          score: 10 - seatOrder,
          breakdown: null,
        })),
        teams: refused,
      }),
    ).rejects.toThrow(/partie terminée: team mode/);

    const left = ((await admin.from("games").select("id")).data ?? []).filter(
      g => !before.has(g.id),
    );
    for (const g of left) {
      gameIds.push(g.id as GameId);
    }

    expect(left).toEqual([]);
  });

  it("says so when the refused game could not be taken back either", async () => {
    // Allowed to open a party but not to delete one: the row stays, and the
    // caller must hear it on top of the original refusal.
    const service = serviceClient();
    const opener = await createTestUser({ admin: false });
    const { data: role } = await service
      .from("roles")
      .insert({
        key: `no-delete-${Date.now().toString(36)}`,
        label: "Sans suppression",
      })
      .select("id")
      .single();
    const roleId = role?.id as string;
    await service.from("role_permissions").insert(
      ["games.read", "games.create"].map(key => ({
        role_id: roleId,
        permission_key: key,
      })),
    );
    await service
      .from("user_roles")
      .insert({ user_id: opener.id, role_id: roleId });
    const before = new Set(
      ((await service.from("games").select("id")).data ?? []).map(g => g.id),
    );

    try {
      await expect(
        createGameRepository(authedClient(opener.accessToken)).create({
          boardgameId: CATAN_ID,
          configId: null,
          playerIds: table,
          teams: [1, 2, 1, null] as unknown as number[],
        }),
      ).rejects.toThrow(
        /^Ajout des joueurs: team mode.*la partie vide n'a pas pu être retirée/,
      );
    } finally {
      const left = (
        (await service.from("games").select("id")).data ?? []
      ).filter(g => !before.has(g.id));
      for (const g of left) {
        gameIds.push(g.id as GameId);
      }
      await deleteTestUser(opener.id);
      await service.from("roles").delete().eq("id", roleId);
    }
  });

  it("records a classic game typed in afterwards when none is given", async () => {
    const finished = await repo().createFinished({
      boardgameId: CATAN_ID,
      endedAt: new Date().toISOString(),
      winnerIds: [table[0]],
      players: table.map((playerId, seatOrder) => ({
        playerId,
        seatOrder,
        score: 10 - seatOrder,
        breakdown: null,
      })),
    });
    gameIds.push(finished.id);

    expect(finished.mode).toBe("classic");
    const record = (await repo().listStats()).find(
      r => r.gameId === finished.id,
    );

    expect(record?.mode).toBe("classic");
    expect(record?.players.map(p => p.team)).toEqual([null, null, null, null]);
  });
});

describe("games adapter — removing (abandoning) a game", () => {
  it("deletes the game and its rows, and recomputes has_games", async () => {
    const admin = serviceClient();
    // A throwaway boardgame so the game is its only one.
    const { data: bg } = await admin
      .from("boardgames")
      .insert({ name: `Abandon ${Date.now().toString(36)}` })
      .select("id")
      .single();
    const bgId = bg?.id as BoardgameId;

    try {
      const game = await repo().create({
        boardgameId: bgId,
        configId: null,
        playerIds,
      });
      await repo().advanceTurn(game.id, 10, 0, 0, 0); // leaves a game_turn

      // Creating the game flipped the boardgame to "has games".
      const before = await admin
        .from("boardgames")
        .select("has_games")
        .eq("id", bgId)
        .single();
      expect(before.data?.has_games).toBe(true);

      await repo().remove(game.id);

      expect(await repo().getPopulated(game.id)).toBeNull();
      const { count } = await admin
        .from("game_players")
        .select("*", { count: "exact", head: true })
        .eq("game_id", game.id);
      expect(count).toBe(0);

      // Deleting its only game recomputed has_games back to false.
      const after = await admin
        .from("boardgames")
        .select("has_games")
        .eq("id", bgId)
        .single();
      expect(after.data?.has_games).toBe(false);
    } finally {
      await admin.from("boardgames").delete().eq("id", bgId);
    }
  });

  it("rethrows a generic error on an invalid id", async () => {
    await expect(repo().remove("not-a-uuid" as GameId)).rejects.toThrow();
  });
});

describe("games adapter — listing & ending", () => {
  it("lists ongoing by default, then moves to ended with a winner", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    const ongoing = await repo().list();
    expect(ongoing.some(g => g.id === game.id)).toBe(true);

    // The list carries participants in play order (seat_order).
    const listed = ongoing.find(g => g.id === game.id);
    expect(listed?.players.map(p => p.id)).toEqual(playerIds);

    // Catan is live and stops on a target; with no config, that target resolves
    // from the config template's `pointsToWin` default (10).
    let populated = await repo().getPopulated(game.id);
    expect(populated?.boardgame.scoring?.timing).toBe("live");
    expect(populated?.boardgame.scoring?.stopCondition).toEqual({
      type: "scoreTarget",
      field: "pointsToWin",
    });
    expect(populated?.boardgame.scoring?.winCondition).toEqual({
      type: "highest",
    });
    expect(populated?.winThreshold).toBe(10);

    // Live scoring: setScore updates a player's running total and logs history,
    // tagged with the tour it happened in.
    await repo().setScore(game.id, playerIds[1], 10, 3);
    await repo().setScore(game.id, playerIds[0], 7, 4);
    populated = await repo().getPopulated(game.id);
    expect(
      populated?.players.find(p => p.playerId === playerIds[1])?.score,
    ).toBe(10);
    // Each change is recorded for the evolution chart, with its tour.
    expect(populated?.scoreEvents).toHaveLength(2);
    expect(populated?.scoreEvents.map(e => e.score).sort()).toEqual(
      [10, 7].sort(),
    );
    expect(populated?.scoreEvents.map(e => e.round).sort()).toEqual([3, 4]);

    await repo().end(game.id, [playerIds[1]]); // scores already persisted

    const stillOngoing = await repo().list();
    expect(stillOngoing.some(g => g.id === game.id)).toBe(false);
    const ended = await repo().list({ status: "ended" });
    expect(ended.some(g => g.id === game.id)).toBe(true);
    // The list item flags the winner and carries the score.
    const endedItem = ended.find(g => g.id === game.id);
    expect(endedItem?.players.filter(p => p.isWinner).map(p => p.id)).toEqual([
      playerIds[1],
    ]);
    expect(endedItem?.players.find(p => p.id === playerIds[1])?.score).toBe(10);

    populated = await repo().getPopulated(game.id);
    expect(populated?.status).toBe("ended");
    expect(populated?.endedAt).not.toBeNull();
    expect(populated?.players.find(p => p.isWinner)?.playerId).toBe(
      playerIds[1],
    );
  });

  it("listStats marks a party the table wins together", async () => {
    const { data: pandemic } = await serviceClient()
      .from("boardgames")
      .select("id")
      .eq("name", "Pandemic")
      .single();
    const game = await repo().create({
      boardgameId: pandemic?.id as BoardgameId,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);
    await repo().end(game.id, playerIds, []);

    const record = (await repo().listStats()).find(r => r.gameId === game.id);

    expect(record?.cooperative).toBe(true);
    expect(record?.players.every(p => p.isWinner)).toBe(true);
  });

  it("listStats returns ended games with boardgame, participants and turns", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // One recorded turn (30s active, 4s over) + two dice rolls, then end.
    await repo().advanceTurn(game.id, 30, 0, 0, 4);
    await repo().addDiceRoll(game.id, tap(8));
    await repo().addDiceRoll(game.id, tap(6));
    await repo().end(
      game.id,
      [playerIds[0]],
      [{ playerId: playerIds[0], score: 12 }],
    );

    const records = await repo().listStats();
    const record = records.find(r => r.gameId === game.id);

    expect(record).toBeDefined();
    expect(record?.boardgameName).toBe("Catan");
    expect(record?.cooperative).toBe(false);
    // Catan tracks 2×d6; its rolls come back in draw order.
    expect(record?.dice).toEqual({ count: 2, sides: 6 });
    expect(record?.diceRolls).toEqual([8, 6]);
    expect(record?.players.map(p => p.playerId).sort()).toEqual(
      [...playerIds].sort(),
    );

    const winner = record?.players.find(p => p.playerId === playerIds[0]);

    expect(winner?.isWinner).toBe(true);
    expect(winner?.score).toBe(12);

    // The turn log carries active time + overtime for the aggregation.
    expect(record?.turns).toHaveLength(1);
    expect(record?.turns[0].playerId).toBe(playerIds[0]);
    expect(record?.turns[0].durationS).toBe(30);
    expect(record?.turns[0].overtimeS).toBe(4);

    // Ongoing games never appear here.
    const ongoing = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(ongoing.id);

    expect((await repo().listStats()).some(r => r.gameId === ongoing.id)).toBe(
      false,
    );

    // A game on a boardgame without dice reports `dice: null`.
    const admin = serviceClient();
    const { data: bg } = await admin
      .from("boardgames")
      .insert({ name: `NoDice-${Date.now().toString(36)}` })
      .select("id")
      .single();
    const noDice = await repo().create({
      boardgameId: bg?.id as BoardgameId,
      configId: null,
      playerIds,
    });
    gameIds.push(noDice.id);
    await repo().end(noDice.id, [playerIds[0]]);

    const noDiceRecord = (await repo().listStats()).find(
      r => r.gameId === noDice.id,
    );

    expect(noDiceRecord?.dice).toBeNull();
    expect(noDiceRecord?.diceRolls).toEqual([]);

    // Clean the throwaway game + boardgame (game first for the FK).
    await admin.from("games").delete().eq("id", noDice.id);
    await admin
      .from("boardgames")
      .delete()
      .eq("id", bg?.id as string);
  });

  it("records final scores passed to end() (final-entry games)", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().end(
      game.id,
      [playerIds[0]],
      [
        { playerId: playerIds[0], score: 104 },
        { playerId: playerIds[1], score: 92 },
        { playerId: playerIds[2], score: 87 },
      ],
    );

    const populated = await repo().getPopulated(game.id);
    expect(
      populated?.players.find(p => p.playerId === playerIds[0])?.score,
    ).toBe(104);
    expect(
      populated?.players.find(p => p.playerId === playerIds[1])?.score,
    ).toBe(92);
  });

  it("records the per-category breakdown passed to end() (category games)", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().end(
      game.id,
      [playerIds[0]],
      [
        {
          playerId: playerIds[0],
          score: 27,
          breakdown: { ours: 12, foret: 15 },
        },
        {
          playerId: playerIds[1],
          score: 20,
          breakdown: { ours: 8, foret: 12 },
        },
      ],
    );

    const populated = await repo().getPopulated(game.id);
    const p0 = populated?.players.find(p => p.playerId === playerIds[0]);
    const p1 = populated?.players.find(p => p.playerId === playerIds[1]);

    expect(p0?.score).toBe(27);
    expect(p0?.scoreBreakdown).toEqual({ ours: 12, foret: 15 });
    expect(p1?.scoreBreakdown).toEqual({ ours: 8, foret: 12 });
    // A player with no scores passed keeps a null breakdown.
    expect(
      populated?.players.find(p => p.playerId === playerIds[2])?.scoreBreakdown,
    ).toBeNull();
  });

  it("resolves the threshold from the config value when set", async () => {
    const admin = serviceClient();
    const { data: cfg } = await admin
      .from("configs")
      .insert({
        boardgame_id: CATAN_ID,
        name: `pts-${Date.now()}`,
        values: { pointsToWin: 12 },
      })
      .select("id")
      .single();
    const cfgId = cfg?.id as string;

    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: cfgId as ConfigId,
      playerIds,
    });

    const populated = await repo().getPopulated(game.id);
    expect(populated?.winThreshold).toBe(12); // config overrides the default

    await admin.from("games").delete().eq("id", game.id);
    await admin.from("configs").delete().eq("id", cfgId);
  });

  it("raises the threshold by an option's modifier (Maître du port)", async () => {
    const admin = serviceClient();
    const { data: cfg } = await admin
      .from("configs")
      .insert({
        boardgame_id: CATAN_ID,
        name: `port-${Date.now()}`,
        values: { pointsToWin: 10, harborMaster: true },
      })
      .select("id")
      .single();
    const cfgId = cfg?.id as string;

    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: cfgId as ConfigId,
      playerIds,
    });

    const populated = await repo().getPopulated(game.id);

    expect(populated?.winThreshold).toBe(11); // 10 + 1 for the harbour master

    await admin.from("games").delete().eq("id", game.id);
    await admin.from("configs").delete().eq("id", cfgId);
  });

  it("resolves no threshold for a non-scored boardgame", async () => {
    const admin = serviceClient();
    const { data: bg } = await admin
      .from("boardgames")
      .insert({ name: `NoScore-${Date.now().toString(36)}` })
      .select("id")
      .single();
    const bgId = bg?.id as BoardgameId;

    const game = await repo().create({
      boardgameId: bgId,
      configId: null,
      playerIds,
    });

    const populated = await repo().getPopulated(game.id);
    expect(populated?.boardgame.scoring).toBeNull();
    expect(populated?.winThreshold).toBeNull();

    await admin.from("games").delete().eq("id", game.id);
    await admin.from("boardgames").delete().eq("id", bgId);
  });

  it("ends without scores (unscored path), leaving every score null", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().end(game.id, [playerIds[0]]); // no scores passed

    const populated = await repo().getPopulated(game.id);
    expect(populated?.status).toBe("ended");
    expect(populated?.players.find(p => p.isWinner)?.playerId).toBe(
      playerIds[0],
    );
    expect(populated?.players.every(p => p.score === null)).toBe(true);
  });

  it("ends on a shared victory, storing every winner and the tie-break trail", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().end(
      game.id,
      [playerIds[0], playerIds[1]],
      [
        { playerId: playerIds[0], score: 10 },
        { playerId: playerIds[1], score: 10 },
        { playerId: playerIds[2], score: 6 },
      ],
      {
        tied: [playerIds[0], playerIds[1]],
        steps: [
          {
            key: "natureTokens",
            label: "Jetons nature",
            values: { [playerIds[0]]: 3, [playerIds[1]]: 3 },
            survivors: [playerIds[0], playerIds[1]],
          },
        ],
        shared: true,
      },
    );

    const populated = await repo().getPopulated(game.id);

    expect(
      populated?.players.filter(p => p.isWinner).map(p => p.playerId),
    ).toEqual(expect.arrayContaining([playerIds[0], playerIds[1]]));
    expect(populated?.players.filter(p => p.isWinner)).toHaveLength(2);
    expect(populated?.tieBreak?.shared).toBe(true);
    expect(populated?.tieBreak?.tied).toEqual([playerIds[0], playerIds[1]]);
    expect(populated?.tieBreak?.steps[0]?.key).toBe("natureTokens");
  });

  it("endCoop marks every player a winner on a shared victory", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().endCoop(game.id, true);

    const populated = await repo().getPopulated(game.id);
    expect(populated?.status).toBe("ended");
    expect(populated?.endedAt).not.toBeNull();
    // The whole table wins together: no individual winner.
    expect(populated?.players.every(p => p.isWinner)).toBe(true);
  });

  it("endCoop marks no winner on a shared defeat", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().endCoop(game.id, false);

    const populated = await repo().getPopulated(game.id);
    expect(populated?.status).toBe("ended");
    expect(populated?.players.some(p => p.isWinner)).toBe(false);
  });

  it("refuses a second count of a party, and keeps the first one", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().end(
      game.id,
      [playerIds[0]],
      [
        { playerId: playerIds[0], score: 12 },
        { playerId: playerIds[1], score: 8 },
        { playerId: playerIds[2], score: 6 },
      ],
    );

    // Another phone at the same table, one count behind: it still has the game
    // on screen as running, and hands in totals of its own.
    await expect(
      repo().end(
        game.id,
        [playerIds[1]],
        [
          { playerId: playerIds[0], score: 3 },
          { playerId: playerIds[1], score: 20 },
          { playerId: playerIds[2], score: 1 },
        ],
      ),
    ).rejects.toThrow(AlreadyEndedError);

    const populated = await repo().getPopulated(game.id);

    // Nothing of the refused count landed — neither the winner it named nor
    // the scores it carried. The sheet is the one the table actually agreed on.
    expect(
      populated?.players.filter(p => p.isWinner).map(p => p.playerId),
    ).toEqual([playerIds[0]]);
    expect(
      populated?.players.find(p => p.playerId === playerIds[1])?.score,
    ).toBe(8);
  });

  it("records the turn the game ends on", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().advanceTurn(game.id, 10, 0, 0, 0);
    await repo().end(game.id, [playerIds[0]], undefined, null, {
      elapsedSeconds: 42,
      pauseCount: 1,
      pauseDurationSeconds: 6,
      overtimeSeconds: 2,
      turnMode: "sequential",
      blockedById: null,
      waitedSeconds: 0,
      staged: false,
    });

    const populated = await repo().getPopulated(game.id);
    const closing = populated?.turns.find(t => t.turnNo === 2);

    expect(populated?.turns).toHaveLength(2);
    expect(closing).toMatchObject({
      playerId: playerIds[1],
      durationS: 42,
      pauseCount: 1,
      pauseDurationS: 6,
      overtimeS: 2,
    });
  });

  it("records the shared round a simultaneous game ends on", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().endCoop(game.id, true, {
      elapsedSeconds: 30,
      pauseCount: 0,
      pauseDurationSeconds: 0,
      overtimeSeconds: 0,
      turnMode: "simultaneous",
      blockedById: playerIds[1],
      waitedSeconds: 8,
      staged: false,
    });

    const populated = await repo().getPopulated(game.id);

    expect(populated?.turns).toHaveLength(1);
    expect(populated?.turns[0]).toMatchObject({
      playerId: null,
      blockedById: playerIds[1],
      waitedS: 8,
    });
  });

  it("stops a party before its points, hands it back, then ends it from there", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);
    const closing = {
      elapsedSeconds: 42,
      pauseCount: 0,
      pauseDurationSeconds: 0,
      overtimeSeconds: 0,
      turnMode: "sequential" as const,
      blockedById: null,
      waitedSeconds: 0,
      staged: false,
    };

    await repo().advanceTurn(game.id, 10, 0, 0, 0);
    await repo().stop(game.id, closing);

    let populated = await repo().getPopulated(game.id);
    expect(populated?.status).toBe("scoring");
    expect(populated?.endedAt).not.toBeNull();
    expect(populated?.turns.find(t => t.turnNo === 2)?.durationS).toBe(42);
    // Still on the table: listed with the parties being played.
    expect((await repo().list()).some(g => g.id === game.id)).toBe(true);
    // A second phone pressing too finds it stopped.
    await expect(repo().stop(game.id, closing)).rejects.toBeInstanceOf(
      AlreadyEndedError,
    );
    // A phone that missed the stop still shows « Tour suivant »: its turn is
    // refused, and nothing moves.
    await expect(
      repo().advanceTurn(game.id, 5, 0, 0, 0, {
        shown: { turn: 2, stage: 1, phase: 0, playerId: playerIds[1] ?? null },
      }),
    ).rejects.toBeInstanceOf(TurnMovedError);
    expect((await repo().getPopulated(game.id))?.turns).toHaveLength(2);

    // Taken back: the turn it stopped on comes off the books, with its time.
    expect(await repo().resume(game.id)).toBe(42);
    populated = await repo().getPopulated(game.id);
    expect(populated?.status).toBe("ongoing");
    expect(populated?.endedAt).toBeNull();
    expect(populated?.turns).toHaveLength(1);
    await expect(repo().resume(game.id)).rejects.toBeInstanceOf(
      AlreadyEndedError,
    );

    await repo().stop(game.id, { ...closing, elapsedSeconds: 50 });
    const stoppedAt = (await repo().getPopulated(game.id))?.endedAt;
    // The closing turn handed again at the end is not written twice.
    await repo().end(game.id, [playerIds[0]], undefined, null, closing);

    populated = await repo().getPopulated(game.id);
    expect(populated?.status).toBe("ended");
    expect(populated?.endedAt).toBe(stoppedAt);
    expect(populated?.turns.map(t => t.durationS)).toEqual([10, 50]);
  });

  it("adds no last turn to a party somebody else already closed", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().end(game.id, [playerIds[0]]);

    await expect(
      repo().end(game.id, [playerIds[1]], undefined, null, {
        elapsedSeconds: 42,
        pauseCount: 0,
        pauseDurationSeconds: 0,
        overtimeSeconds: 0,
        turnMode: "sequential",
        blockedById: null,
        waitedSeconds: 0,
        staged: false,
      }),
    ).rejects.toBeInstanceOf(AlreadyEndedError);

    const populated = await repo().getPopulated(game.id);

    expect(populated?.turns).toHaveLength(0);
  });

  it("refuses a closing turn on a party that does not exist", async () => {
    await expect(
      repo().end("not-a-uuid" as GameId, [], undefined, null, {
        elapsedSeconds: 1,
        pauseCount: 0,
        pauseDurationSeconds: 0,
        overtimeSeconds: 0,
        turnMode: "sequential",
        blockedById: null,
        waitedSeconds: 0,
        staged: false,
      }),
    ).rejects.toThrow(/Fin de la partie/);
  });

  it("records a party once when two phones hand in their count together", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // Two clients started together, on the very same party: which one lands
    // first is the database's to settle, never the screen's.
    const both = await Promise.allSettled([
      repo().end(game.id, [playerIds[0]]),
      repo().end(game.id, [playerIds[1]]),
    ]);

    expect(both.filter(r => r.status === "fulfilled")).toHaveLength(1);

    const refused = both.find(r => r.status === "rejected");

    expect(refused?.reason).toBeInstanceOf(AlreadyEndedError);

    const populated = await repo().getPopulated(game.id);

    // One winner and one only: the losing run stopped on the status and never
    // reached the players, so it wrote nothing over the winning one.
    expect(populated?.players.filter(p => p.isWinner)).toHaveLength(1);
  });

  it("endCoop refuses a party somebody has already recorded", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    await repo().endCoop(game.id, true);

    await expect(repo().endCoop(game.id, false)).rejects.toThrow(
      AlreadyEndedError,
    );

    const populated = await repo().getPopulated(game.id);

    // A shared victory the second call would have turned into a shared defeat.
    expect(populated?.players.every(p => p.isWinner)).toBe(true);
  });
});

describe("games adapter — the score form, held by one phone", () => {
  /** A phone of its own at the same table: same account, its own device. */
  function phone() {
    return createGameRepository(
      authedClient(user.accessToken),
      crypto.randomUUID(),
    );
  }

  async function freshGame() {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    return game;
  }

  it("hands a stopped party back only once nobody else is scoring it", async () => {
    const game = await freshGame();
    const scorer = phone();
    const other = phone();

    await scorer.stop(game.id, null);
    await scorer.claimScoring(game.id);

    await expect(other.resume(game.id)).rejects.toBeInstanceOf(
      ScoringLockedError,
    );
    expect((await repo().getPopulated(game.id))?.status).toBe("scoring");

    // The one filling the sheet may change its mind.
    await scorer.resume(game.id);
    expect((await repo().getPopulated(game.id))?.status).toBe("ongoing");
  });

  it("leaves a party stopped under a « Tour suivant » where it stopped", async () => {
    const game = await freshGame();
    const admin = serviceClient();
    const { url, anonKey } = localSupabaseEnv();
    // The stop lands on another phone just as this one, the game read, moves
    // the party on.
    const racing = createClient<Database>(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: { Authorization: `Bearer ${user.accessToken}` },
        fetch: async (input, init) => {
          if (goesTo(input, "/rpc/advance_turn")) {
            await admin
              .from("games")
              .update({ status: "scoring" })
              .eq("id", game.id);
          }

          return fetch(input, init);
        },
      },
    });

    await expect(
      createGameRepository(racing).advanceTurn(game.id, 30, 0, 0, 0),
    ).rejects.toBeInstanceOf(TurnMovedError);

    const stopped = await repo().getPopulated(game.id);

    expect(stopped?.turn).toBe(1);
    expect(stopped?.turns).toEqual([]);
  });

  it("lets a player who passed as the party stopped back in when it resumes", async () => {
    const game = await freshGame();
    const admin = serviceClient();

    await admin.from("game_turns").insert({
      game_id: game.id,
      player_id: playerIds[0],
      round: 1,
      turn_no: 1,
      duration_s: 30,
    });
    await admin
      .from("game_stage_passes")
      .insert({ game_id: game.id, player_id: playerIds[0], stage: 1 });
    await repo().stop(game.id, null);

    expect(await repo().resume(game.id)).toBe(30);

    const { count } = await admin
      .from("game_stage_passes")
      .select("id", { count: "exact", head: true })
      .eq("game_id", game.id);

    expect(count).toBe(0);
  });

  it("hands a party's turns back in play order, whatever order they were stored in", async () => {
    const game = await freshGame();
    const admin = serviceClient();

    // Stored last turn first: the order the table reads them in must not
    // depend on where the database happened to put them.
    for (const turnNo of [3, 2, 1]) {
      await admin.from("game_turns").insert({
        game_id: game.id,
        player_id: playerIds[(turnNo - 1) % playerIds.length],
        round: 1,
        turn_no: turnNo,
        duration_s: 10 * turnNo,
      });
    }

    const populated = await repo().getPopulated(game.id);

    expect(populated?.turns.map(t => t.turnNo)).toEqual([1, 2, 3]);
  });

  it("records the turn a party stops on once, though « Tour suivant » got there first", async () => {
    const game = await freshGame();
    const admin = serviceClient();

    // The turn row of a « Tour suivant » that lands just before the stop,
    // its step to the next turn not taken yet.
    await admin.from("game_turns").insert({
      game_id: game.id,
      player_id: playerIds[0],
      round: 1,
      turn_no: 1,
      duration_s: 30,
    });
    await repo().stop(game.id, {
      elapsedSeconds: 31,
      pauseCount: 0,
      pauseDurationSeconds: 0,
      overtimeSeconds: 0,
      turnMode: "sequential",
      blockedById: null,
      waitedSeconds: 0,
      staged: false,
    });

    const stopped = await repo().getPopulated(game.id);

    expect(stopped?.turns.map(t => t.durationS)).toEqual([30]);
    expect(stopped?.turn).toBe(1);
    // Kept out of the books until scored.
    expect((await repo().listStats()).some(r => r.gameId === game.id)).toBe(
      false,
    );

    await repo().end(game.id, [playerIds[0]]);

    await expect(repo().stop(game.id, null)).rejects.toBeInstanceOf(
      AlreadyEndedError,
    );
    await expect(repo().resume(game.id)).rejects.toBeInstanceOf(
      AlreadyEndedError,
    );
  });

  it("reports any other failure of a stop or a resume as it is", async () => {
    const notAGame = "not-a-game" as GameId;

    await expect(repo().stop(notAGame, null)).rejects.toThrow(
      /^Fin de la partie: /,
    );
    await expect(repo().resume(notAGame)).rejects.toThrow(
      /^Reprise de la partie: /,
    );
  });

  it("gives the form to the first phone and tells the second who has it", async () => {
    const game = await freshGame();
    const first = phone();
    const second = phone();

    const mine = await first.claimScoring(game.id);
    const theirs = await second.claimScoring(game.id);

    expect(mine.holder).toBe("me");
    expect(mine.lockedAt).toBeInstanceOf(Date);
    expect(theirs).toEqual({ holder: "other", lockedAt: mine.lockedAt });
  });

  it("settles two phones asking at once: one holds the form, never both", async () => {
    const game = await freshGame();

    const both = await Promise.all([
      phone().claimScoring(game.id),
      phone().claimScoring(game.id),
    ]);

    expect(both.map(lock => lock.holder).sort()).toEqual(["me", "other"]);
  });

  it("refuses the count of a phone that does not hold the form, and writes nothing", async () => {
    const game = await freshGame();
    const holder = phone();
    const late = phone();

    await holder.claimScoring(game.id);

    await expect(
      late.end(
        game.id,
        [playerIds[1]],
        [{ playerId: playerIds[1], score: 20 }],
        null,
        {
          elapsedSeconds: 30,
          pauseCount: 0,
          pauseDurationSeconds: 0,
          overtimeSeconds: 0,
          turnMode: "sequential",
          blockedById: null,
          waitedSeconds: 0,
          staged: false,
        },
      ),
    ).rejects.toBeInstanceOf(ScoringLockedError);

    const populated = await repo().getPopulated(game.id);

    expect(populated?.status).toBe("ongoing");
    expect(populated?.turns).toHaveLength(0);
    expect(populated?.players.map(p => p.score)).toEqual([null, null, null]);

    await holder.end(
      game.id,
      [playerIds[0]],
      [{ playerId: playerIds[0], score: 12 }],
    );

    const ended = await repo().getPopulated(game.id);

    expect(ended?.status).toBe("ended");
    expect(ended?.players.find(p => p.isWinner)?.playerId).toBe(playerIds[0]);
  });

  it("frees the form on release, for its holder only", async () => {
    const game = await freshGame();
    const holder = phone();
    const other = phone();

    await holder.claimScoring(game.id);
    await other.releaseScoring(game.id);

    expect((await other.claimScoring(game.id)).holder).toBe("other");

    await holder.releaseScoring(game.id);

    expect((await other.claimScoring(game.id)).holder).toBe("me");
  });

  it("keeps the time the form was taken when its holder asks again", async () => {
    const game = await freshGame();
    const holder = phone();

    const first = await holder.claimScoring(game.id);
    const again = await holder.claimScoring(game.id);

    expect(again.lockedAt).toEqual(first.lockedAt);
  });

  it("lets another phone take the form over only ten minutes on", async () => {
    const game = await freshGame();
    const holder = phone();
    const other = phone();

    await holder.claimScoring(game.id);

    expect((await other.claimScoring(game.id, { takeOver: true })).holder).toBe(
      "other",
    );

    await serviceClient()
      .from("games")
      .update({
        scoring_locked_at: new Date(Date.now() - 10 * 60_000).toISOString(),
      })
      .eq("id", game.id);

    expect((await other.claimScoring(game.id, { takeOver: true })).holder).toBe(
      "me",
    );
    await expect(holder.end(game.id, [playerIds[0]])).rejects.toBeInstanceOf(
      ScoringLockedError,
    );
  });

  it("lets nobody take the form of a party that is over", async () => {
    const game = await freshGame();

    await repo().end(game.id, [playerIds[0]]);

    await expect(phone().claimScoring(game.id)).rejects.toBeInstanceOf(
      AlreadyEndedError,
    );
  });

  it("records a party whole or not at all", async () => {
    const game = await freshGame();
    const stranger = crypto.randomUUID() as PlayerId;

    await expect(
      repo().end(
        game.id,
        [playerIds[0]],
        [
          { playerId: playerIds[0], score: 12 },
          { playerId: stranger, score: 3 },
        ],
        null,
        {
          elapsedSeconds: 30,
          pauseCount: 0,
          pauseDurationSeconds: 0,
          overtimeSeconds: 0,
          turnMode: "sequential",
          blockedById: null,
          waitedSeconds: 0,
          staged: false,
        },
      ),
    ).rejects.toThrow(/scores reached 1 of 2 players/);

    const populated = await repo().getPopulated(game.id);

    expect(populated?.status).toBe("ongoing");
    expect(populated?.turns).toHaveLength(0);
    expect(populated?.players.map(p => p.score)).toEqual([null, null, null]);
  });

  it("tells a phone opening the party who holds the form already", async () => {
    const game = await freshGame();
    const holder = phone();
    const newcomer = phone();

    /** The first reading the watch hands over, before any change. */
    const firstReading = (repository: ReturnType<typeof phone>) =>
      new Promise<ScoringLock>(resolve => {
        const stop = repository.watchScoringLock(game.id, lock => {
          stop();
          resolve(lock);
        });
      });

    expect(await firstReading(newcomer)).toEqual({
      holder: null,
      lockedAt: null,
    });

    const taken = await holder.claimScoring(game.id);

    expect(await firstReading(newcomer)).toEqual({
      holder: "other",
      lockedAt: taken.lockedAt,
    });
    expect((await firstReading(holder)).holder).toBe("me");
  });

  it("says nothing to a screen gone before the first reading", async () => {
    const game = await freshGame();
    const heard: unknown[] = [];

    phone().watchScoringLock(game.id, lock => heard.push(lock))();
    // The reading the screen no longer waits for, then a beat for it to land.
    await phone().claimScoring(game.id);
    await new Promise(resolve => setTimeout(resolve, 200));

    expect(heard).toEqual([]);
  });

  it("never lets a reading older than this phone's claim hand the form back to nobody", async () => {
    const game = await freshGame();
    // The screen's first reading set out before the claim, and is answered
    // only once the claim has landed — a slow response on a busy phone.
    let answerLate!: () => void;
    const claimLanded = new Promise<void>(resolve => {
      answerLate = resolve;
    });
    let held = 0;
    const slow: typeof fetch = async (input, init) => {
      const response = await fetch(input, init);

      if (held === 0 && goesTo(input, "select=scoring_lock")) {
        held += 1;
        await claimLanded;
      }

      return response;
    };
    const holder = createGameRepository(
      authedClient(user.accessToken, slow),
      crypto.randomUUID(),
    );
    const heard: ScoringLock[] = [];
    const stop = holder.watchScoringLock(game.id, lock => heard.push(lock));

    try {
      // The first reading is on its way: the phone opens the form meanwhile.
      await vi.waitFor(() => expect(held).toBe(1), { timeout: 10_000 });
      expect((await holder.claimScoring(game.id)).holder).toBe("me");

      answerLate();
      // The reading taken as the claim landed, and a beat for the late one.
      await vi.waitFor(() => expect(heard.at(-1)?.holder).toBe("me"), {
        timeout: 10_000,
      });
      await new Promise(resolve => setTimeout(resolve, 300));

      expect(heard.at(-1)?.holder).toBe("me");
    } finally {
      stop();
    }
  });

  it("refuses a winner who is not at the table", async () => {
    const game = await freshGame();

    await expect(
      repo().end(game.id, [crypto.randomUUID() as PlayerId]),
    ).rejects.toThrow(/winners reached 0 of 1 players/);
  });
});

describe("games adapter — following a party from another phone", () => {
  /** A phone's screen: its own client, and its own device. */
  function phone() {
    return createGameRepository(
      authedClient(user.accessToken),
      crypto.randomUUID(),
    );
  }

  it("hears a launch made before its channel joined", async () => {
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
    });
    gameIds.push(game.id);

    // Launched on another phone before this one's channel is up: that change
    // is never delivered to it — only the reading taken once the channel has
    // joined can tell it. Launching first makes that the only way to hear it.
    await phone().launch(game.id);

    let heard = 0;
    const stop = phone().watchLaunch(game.id, () => {
      heard += 1;
    });

    try {
      await vi.waitFor(() => expect(heard).toBe(1), { timeout: 10_000 });
    } finally {
      stop();
    }
  });
});

describe("games adapter — error mapping", () => {
  const BAD_UUID = "not-a-uuid";

  it("rethrows a generic error on an invalid id (getPopulated/advanceTurn/end/undoTurn)", async () => {
    // An invalid UUID is a 22P02 DB error → the generic rethrow in each method.
    await expect(repo().getPopulated(BAD_UUID as GameId)).rejects.toThrow();

    await expect(
      repo().advanceTurn(BAD_UUID as GameId, 10, 0, 0, 0),
    ).rejects.toThrow();

    await expect(
      repo().end(BAD_UUID as GameId, [playerIds[0]]),
    ).rejects.toThrow();

    await expect(repo().endCoop(BAD_UUID as GameId, true)).rejects.toThrow();

    await expect(repo().undoTurn(BAD_UUID as GameId, 1)).rejects.toThrow();
  });

  it("rethrows a generic error when create references a bad boardgame id", async () => {
    await expect(
      repo().create({
        boardgameId: BAD_UUID as BoardgameId,
        configId: null,
        playerIds: [],
      }),
    ).rejects.toThrow();
  });
});

describe("games adapter — recording a finished game", () => {
  it("stores an already-finished game with scores, winner and end date", async () => {
    const endedAt = "2026-02-10T12:00:00.000Z";
    const game = await repo().createFinished({
      boardgameId: CATAN_ID,
      endedAt,
      winnerIds: [playerIds[1]],
      players: [
        { playerId: playerIds[0], seatOrder: 0, score: 8, breakdown: null },
        {
          playerId: playerIds[1],
          seatOrder: 1,
          score: 11,
          breakdown: { a: 6, b: 5 },
        },
        { playerId: playerIds[2], seatOrder: 2, score: 7, breakdown: null },
      ],
    });
    gameIds.push(game.id);

    expect(game.status).toBe("ended");
    expect(new Date(game.endedAt ?? "").toISOString()).toBe(endedAt);

    // Filed under the evening it was played, not the evening it was typed in:
    // « Parties » prints and filters on the start, so the column's own `now()`
    // would have put a February game on today's list.
    expect(new Date(game.startedAt).toISOString()).toBe(endedAt);

    // Never listed among ongoing games; shows under ended, and counts in stats.
    expect((await repo().list()).some(g => g.id === game.id)).toBe(false);
    expect(
      (await repo().list({ status: "ended" })).some(g => g.id === game.id),
    ).toBe(true);
    expect((await repo().listStats()).some(r => r.gameId === game.id)).toBe(
      true,
    );

    const populated = await repo().getPopulated(game.id);
    const p0 = populated?.players.find(p => p.playerId === playerIds[0]);
    const p1 = populated?.players.find(p => p.playerId === playerIds[1]);

    expect(p1?.isWinner).toBe(true);
    expect(p1?.score).toBe(11);
    expect(p1?.scoreBreakdown).toEqual({ a: 6, b: 5 });
    expect(p0?.isWinner).toBe(false);
    expect(p0?.score).toBe(8);
    expect(p0?.scoreBreakdown).toBeNull();
  });

  it("stores an unscored finished game (null scores, just a winner)", async () => {
    const game = await repo().createFinished({
      boardgameId: CATAN_ID,
      endedAt: new Date().toISOString(),
      winnerIds: [playerIds[0]],
      players: playerIds.map((id, i) => ({
        playerId: id,
        seatOrder: i,
        score: null,
        breakdown: null,
      })),
    });
    gameIds.push(game.id);

    const populated = await repo().getPopulated(game.id);
    const winner = populated?.players.find(p => p.playerId === playerIds[0]);

    expect(winner?.isWinner).toBe(true);
    expect(winner?.score).toBeNull();
    // A single winner is no ex æquo: nothing to explain in the recap.
    expect(populated?.tieBreak).toBeNull();
  });

  it("stores a finished game with a shared victory (several winners)", async () => {
    const game = await repo().createFinished({
      boardgameId: CATAN_ID,
      endedAt: new Date().toISOString(),
      winnerIds: [playerIds[0], playerIds[2]],
      players: playerIds.map((id, i) => ({
        playerId: id,
        seatOrder: i,
        score: i === 1 ? 5 : 9,
        breakdown: null,
      })),
    });
    gameIds.push(game.id);

    const populated = await repo().getPopulated(game.id);

    expect(populated?.players.filter(p => p.isWinner)).toHaveLength(2);
    expect(populated?.tieBreak?.shared).toBe(true);
    expect(populated?.tieBreak?.tied).toEqual([playerIds[0], playerIds[2]]);
    expect(populated?.tieBreak?.steps).toEqual([]);
  });

  it("stores the manches of a finished game entered with its goal detail", async () => {
    // Only Catan carries a written-down id; every game seeded since draws one
    // at insert, so it has to be looked up by name.
    const { data: wingspan } = await serviceClient()
      .from("boardgames")
      .select("id")
      .eq("name", "Wingspan")
      .single();

    const game = await repo().createFinished({
      boardgameId: wingspan?.id as BoardgameId,
      endedAt: new Date().toISOString(),
      winnerIds: [playerIds[0]],
      players: playerIds.map((id, i) => ({
        playerId: id,
        seatOrder: i,
        score: i === 0 ? 90 : 70,
        breakdown: null,
      })),
      stages: [
        { stage: 1, goalKey: "totalBirds", goalParams: {}, turns: 8 },
        {
          stage: 2,
          goalKey: "eggsInHabitat",
          goalParams: { habitat: "sea" },
          turns: 7,
        },
      ],
      stageScores: [
        { stage: 1, playerId: playerIds[0], points: 4 },
        { stage: 1, playerId: playerIds[1], points: 1 },
        { stage: 2, playerId: playerIds[0], points: 3 },
        { stage: 2, playerId: playerIds[1], points: 0 },
      ],
    });
    gameIds.push(game.id);

    const populated = await repo().getPopulated(game.id);

    expect(populated?.stages).toHaveLength(2);
    expect(populated?.stages[1]).toMatchObject({
      stage: 2,
      goalKey: "eggsInHabitat",
      goalParams: { habitat: "sea" },
      turns: 7,
    });
    expect(populated?.stageScores).toHaveLength(4);

    // The goal detail is what the stats read a tile's worth from, so a game
    // entered after the fact must reach them exactly like a game played live.
    const record = (await repo().listStats()).find(r => r.gameId === game.id);

    expect(record?.stageGoals).toHaveLength(2);
    expect(record?.stageGoals?.[0]?.points).toContainEqual({
      playerId: playerIds[0],
      points: 4,
    });
  });

  it("rejects a manche score attributed to someone who wasn't there", async () => {
    const admin = serviceClient();
    const { data: wingspan } = await admin
      .from("boardgames")
      .select("id")
      .eq("name", "Wingspan")
      .single();

    await expect(
      repo().createFinished({
        boardgameId: wingspan?.id as BoardgameId,
        endedAt: new Date().toISOString(),
        winnerIds: [playerIds[0]],
        players: playerIds.map((id, i) => ({
          playerId: id,
          seatOrder: i,
          score: 50,
          breakdown: null,
        })),
        stages: [{ stage: 1, goalKey: "totalBirds", goalParams: {}, turns: 8 }],
        stageScores: [
          { stage: 1, playerId: crypto.randomUUID() as PlayerId, points: 4 },
        ],
      }),
    ).rejects.toThrow(/partie terminée/);
  });

  it("rejects a bad boardgame id, then an unknown player (FK violations)", async () => {
    await expect(
      repo().createFinished({
        boardgameId: "not-a-uuid" as BoardgameId,
        endedAt: new Date().toISOString(),
        winnerIds: [playerIds[0]],
        players: [
          {
            playerId: playerIds[0],
            seatOrder: 0,
            score: null,
            breakdown: null,
          },
        ],
      }),
    ).rejects.toThrow(/partie terminée/);

    const bad = crypto.randomUUID() as PlayerId;

    await expect(
      repo().createFinished({
        boardgameId: CATAN_ID,
        endedAt: new Date().toISOString(),
        winnerIds: [playerIds[0]],
        players: [
          { playerId: playerIds[0], seatOrder: 0, score: 1, breakdown: null },
          { playerId: bad, seatOrder: 1, score: 2, breakdown: null },
        ],
      }),
    ).rejects.toThrow(/partie terminée/);
  });
});

describe("games adapter — extensions", () => {
  /**
   * A party of Catan opened on Marins' « Les quatre îles » — the scenario that
   * imposes its own finish line, which is what makes it worth playing here.
   */
  async function openFourIslands() {
    const admin = serviceClient();
    const { data: ext } = await admin
      .from("extensions")
      .select("id")
      .eq("name", "Catan - Marins")
      .single();
    const extId = ext?.id as ExtensionId;
    const { data: sc } = await admin
      .from("extension_scenarios")
      .select("id")
      .eq("name", "Les quatre îles")
      .single();
    const scId = sc?.id as ExtensionScenarioId;

    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
      extensionIds: [extId],
      scenarioByExtension: { [extId]: scId },
    });

    gameIds.push(game.id);

    return { game, extId, scId };
  }

  it("records active extensions and locks the win target to the scenario", async () => {
    const { game, scId } = await openFourIslands();
    const populated = await repo().getPopulated(game.id);

    expect(populated?.extensions.map(e => e.name)).toEqual(["Catan - Marins"]);
    expect(populated?.extensions[0].scenarioId).toBe(scId);
    // Four Islands imposes 13, overriding Catan's editable pointsToWin (10),
    // with no extension modifier.
    expect(populated?.winThreshold).toBe(13);

    // The list carries it too: the history is where a Marins game has to stop
    // looking like any other game of Catan.
    const listed = (await repo().list()).find(g => g.id === game.id);

    expect(listed?.extensions).toEqual([
      { name: "Catan - Marins", scenarioName: "Les quatre îles" },
    ]);
  });

  it("without a scenario, keeps the base game's configured win target", async () => {
    const admin = serviceClient();
    const { data: ext } = await admin
      .from("extensions")
      .select("id")
      .eq("name", "Catan - Marins")
      .single();
    const extId = ext?.id as ExtensionId;

    // The extension active but no scenario chosen (scenario_id null).
    const game = await repo().create({
      boardgameId: CATAN_ID,
      configId: null,
      playerIds,
      extensionIds: [extId],
    });
    gameIds.push(game.id);

    const populated = await repo().getPopulated(game.id);

    expect(populated?.extensions[0].scenarioId).toBeNull();
    // No scenario → the win target falls back to the config template default (10).
    expect(populated?.winThreshold).toBe(10);

    const listed = (await repo().list()).find(g => g.id === game.id);

    expect(listed?.extensions).toEqual([
      { name: "Catan - Marins", scenarioName: null },
    ]);
  });

  it("resolves the same finish line in the books as on the table", async () => {
    const { game } = await openFourIslands();

    await repo().advanceTurn(game.id, 30, 0, 0, 0);
    await repo().end(
      game.id,
      [playerIds[0]],
      [{ playerId: playerIds[0], score: 13 }],
    );

    const record = (await repo().listStats()).find(r => r.gameId === game.id);

    // A race only compares to another when the line sat in the same place, so
    // the stats row has to say 13 exactly like the play screen did.
    expect(record?.winThreshold).toBe(13);
    expect(record?.rounds).toBe(1);
    expect(record?.extensions).toEqual([
      { name: "Catan - Marins", scenarioName: "Les quatre îles" },
    ]);
  });

  it("rejects an unknown extension id (FK violation)", async () => {
    const admin = serviceClient();
    const before = new Set(
      ((await admin.from("games").select("id")).data ?? []).map(g => g.id),
    );
    const bad = crypto.randomUUID() as ExtensionId;

    await expect(
      repo().create({
        boardgameId: CATAN_ID,
        configId: null,
        playerIds,
        extensionIds: [bad],
      }),
    ).rejects.toThrow(/Ajout des extensions/);

    // Track the orphan game (inserted before game_extensions failed).
    const after = (await admin.from("games").select("id")).data ?? [];
    for (const g of after) {
      if (!before.has(g.id)) {
        gameIds.push(g.id as GameId);
      }
    }
  });
});
