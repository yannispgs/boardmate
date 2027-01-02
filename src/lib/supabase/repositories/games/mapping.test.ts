import { describe, expect, it } from "vitest";

import {
  type GameRow,
  type PopulatedRow,
  type StatsRow,
  toGame,
  toGameTurn,
  toPopulatedGame,
  toStatsRecord,
} from "./mapping";

/*
 * The fallbacks below guard rows a healthy, migrated database never returns —
 * a column not there yet, a joined row that can't be missing. Built by hand,
 * since no real query can hand them back.
 */

/** A games row, as a backend predating the newer columns would return it. */
function gameRow(overrides: Partial<GameRow> = {}): GameRow {
  return {
    id: "g1",
    session_id: "s1",
    boardgame_id: "b1",
    config_id: null,
    config_values: null,
    status: "ongoing",
    mode: "classic",
    round: 1,
    turn: 1,
    stage: 1,
    current_player_id: null,
    started_at: "2026-12-01T20:00:00Z",
    ended_at: null,
    tie_break: null,
    ...overrides,
  } as GameRow;
}

const turnRow = {
  id: "t1",
  game_id: "g1",
  player_id: null,
  round: 1,
  turn_no: 1,
  stage: null,
  duration_s: 30,
} as unknown as Parameters<typeof toGameTurn>[0];

describe("toGame", () => {
  it("defaults the columns a backend may not have yet", () => {
    const game = toGame(gameRow());

    expect(game.phase).toBe(0);
    expect(game.currentPlayerId).toBeNull();
    expect(game.playStartedAt).toBeNull();
  });

  it("keeps the columns a migrated backend returns", () => {
    const game = toGame(
      gameRow({
        phase: 2,
        current_player_id: "p1",
        play_started_at: "2026-12-01T20:05:00Z",
      }),
    );

    expect(game.phase).toBe(2);
    expect(game.currentPlayerId).toBe("p1");
    expect(game.playStartedAt).toBe("2026-12-01T20:05:00Z");
  });
});

describe("toGameTurn", () => {
  it("defaults the wait and the pause/overtime columns a backend may lack", () => {
    const turn = toGameTurn(turnRow);

    expect(turn.blockedById).toBeNull();
    expect(turn.waitedS).toBe(0);
    expect(turn.pauseCount).toBe(0);
    expect(turn.pauseDurationS).toBe(0);
    expect(turn.overtimeS).toBe(0);
  });
});

describe("toStatsRecord", () => {
  const statsRow = {
    id: "g1",
    boardgame_id: "b1",
    ended_at: "2026-12-01T22:00:00Z",
    round: 4,
    mode: "classic",
    config_values: null,
    boardgame: null,
    config: null,
    game_extensions: [],
    game_players: [
      {
        player_id: "p1",
        seat_order: 0,
        is_winner: true,
        score: 10,
        score_breakdown: null,
        team: null,
        player: null,
      },
    ],
    game_turns: [
      {
        player_id: "p1",
        round: 1,
        duration_s: 30,
        pause_duration_s: null,
        overtime_s: null,
      },
    ],
    dice_rolls: [],
    game_stages: [{ stage: 1, goal_key: "eggs", goal_params: null }],
    game_stage_scores: [],
    game_phases: [],
  } satisfies StatsRow;

  it("falls back on the joined rows that can't be missing", () => {
    const record = toStatsRecord(statsRow);

    expect(record.boardgameName).toBe("");
    expect(record.players[0]?.name).toBe("?");
  });

  it("says whether the game is won by a camp", () => {
    const boardgame = {
      name: "Cerbère",
      kind: "competitive",
      dice: null,
      scoring: null,
      stages: null,
      config_templates: null,
    };
    const campsOf = (row: StatsRow) => toStatsRecord(row).camps;

    expect(campsOf({ ...statsRow, boardgame })).toBe(false);
    expect(
      campsOf({
        ...statsRow,
        boardgame: { ...boardgame, end_camps: { camps: [], fates: [] } },
      }),
    ).toBe(true);
  });

  it("defaults the columns a backend may not have yet", () => {
    const record = toStatsRecord(statsRow);

    expect(record.turns[0]?.pauseDurationS).toBe(0);
    expect(record.turns[0]?.overtimeS).toBe(0);
    expect(record.stageGoals?.[0]?.goalParams).toEqual({});
  });
});

describe("toPopulatedGame", () => {
  const populatedRow = {
    ...gameRow({ current_player_id: "p-gone" }),
    boardgame: { id: "b1", name: "Wingspan", config_templates: null },
    config: null,
    game_players: [],
    game_turns: [turnRow],
    game_extensions: [],
    score_events: [],
    dice_rolls: [],
    game_stage_passes: [],
    game_stages: [{ stage: 1, goal_key: "eggs", goal_params: null, turns: 8 }],
    game_stage_scores: [],
    game_milestones: [],
    game_phases: [],
  } as unknown as PopulatedRow;

  it("seats no current player when the one named isn't at the table", () => {
    expect(toPopulatedGame(populatedRow).currentPlayer).toBeNull();
  });

  it("puts a seat in the first season when the row names none", () => {
    const seat = { game_id: "g1", player_id: "p1", player: { id: "p1" } };
    const seasons = toPopulatedGame({
      ...populatedRow,
      game_players: [
        { ...seat, seat_order: 0 },
        { ...seat, player_id: "p2", seat_order: 1, season: 3 },
      ],
    } as unknown as PopulatedRow).players.map(p => p.season);

    expect(seasons).toEqual([1, 3]);
  });

  it("keeps a claim's own points, and says nothing of them otherwise", () => {
    const claim = { player_id: "p1", stage: 1, created_at: "2027-01-02" };
    const { milestoneClaims } = toPopulatedGame({
      ...populatedRow,
      game_milestones: [
        { ...claim, milestone_key: "a", points: null },
        { ...claim, milestone_key: "b", points: 0 },
      ],
    } as unknown as PopulatedRow);

    expect(milestoneClaims).toStrictEqual([
      { playerId: "p1", milestoneKey: "a", stage: 1 },
      { playerId: "p1", milestoneKey: "b", stage: 1, points: 0 },
    ]);
  });

  it("reads a party that drew no milestone as an empty draw", () => {
    expect(toPopulatedGame(populatedRow).milestoneDraw).toEqual([]);
    expect(
      toPopulatedGame({ ...populatedRow, milestone_draw: ["a"] }).milestoneDraw,
    ).toEqual(["a"]);
  });

  it("defaults a manche's goal parameters", () => {
    expect(toPopulatedGame(populatedRow).stages[0]?.goalParams).toEqual({});
  });
});
