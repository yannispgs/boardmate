import { describe, expect, it } from "vitest";

import type { PlayerId, ScoreSheetItem } from "@/lib/domain";
import {
  categoryOutcome,
  climbInTeams,
  inTeams,
  pairOutcome,
  settledRanking,
  teamResult,
  totalOutcome,
} from "./end-outcome";

const id = (name: string) => name as PlayerId;

const sheet: ScoreSheetItem[] = [
  { key: "birds", label: "Oiseaux" },
  { key: "cones", label: "Pommes de pin" },
];

describe("categoryOutcome", () => {
  it("sums each player's sheet, ranks them and crowns the lone leader", () => {
    const outcome = categoryOutcome(
      sheet,
      {
        ana: { birds: 10, cones: 3 },
        bob: { birds: 4, cones: 2 },
      },
      [id("ana"), id("bob")],
    );

    expect(outcome.scores).toEqual([
      { playerId: "ana", score: 13, breakdown: { birds: 10, cones: 3 } },
      { playerId: "bob", score: 6, breakdown: { birds: 4, cones: 2 } },
    ]);
    expect(outcome.ranking.map(r => [r.playerId, r.rank])).toEqual([
      ["ana", 1],
      ["bob", 2],
    ]);
    expect(outcome.winners).toEqual(["ana"]);
    expect(outcome.piles).toBeNull();
    expect(outcome.values).toEqual({
      ana: { birds: 10, cones: 3 },
      bob: { birds: 4, cones: 2 },
    });
  });

  it("names nobody while the leaders are level", () => {
    const outcome = categoryOutcome(
      sheet,
      { ana: { birds: 5 }, bob: { birds: 5 } },
      [id("ana"), id("bob")],
    );

    expect(outcome.winners).toEqual([]);
    expect(outcome.ranking.every(r => r.rank === 1)).toBe(true);
  });

  it("scores a player whose sheet was never filled in as zero", () => {
    const outcome = categoryOutcome(sheet, {}, [id("ana")]);

    expect(outcome.scores).toEqual([
      { playerId: "ana", score: 0, breakdown: {} },
    ]);
  });
});

describe("pairOutcome", () => {
  it("multiplies each seat's two piles, ranks them and keeps the piles", () => {
    const seats = [id("ana"), id("bob"), id("cid")];
    // Piles round the circle: ana|bob = 2, bob|cid = 5, cid|ana = 3.
    const piles = { pile0: 2, pile1: 5, pile2: 3 };
    const outcome = pairOutcome(seats, piles);

    expect(outcome.scores).toEqual([
      { playerId: "ana", score: 6, breakdown: { left: 3, right: 2 } },
      { playerId: "bob", score: 10, breakdown: { left: 2, right: 5 } },
      { playerId: "cid", score: 15, breakdown: { left: 5, right: 3 } },
    ]);
    expect(outcome.ranking.map(r => r.playerId)).toEqual(["cid", "bob", "ana"]);
    expect(outcome.winners).toEqual(["cid"]);
    expect(outcome.piles).toBe(piles);
    expect(outcome.values).toBeNull();
  });

  it("names nobody when two seats end on the same product", () => {
    const seats = [id("ana"), id("bob")];
    const outcome = pairOutcome(seats, { pile0: 4, pile1: 4 });

    expect(outcome.winners).toEqual([]);
  });
});

describe("totalOutcome", () => {
  const scores = [
    { playerId: id("ana"), score: 12 },
    { playerId: id("bob"), score: 30 },
  ];

  it("crowns the highest total by default", () => {
    const outcome = totalOutcome(scores, { type: "highest" }, null);

    expect(outcome.winners).toEqual(["bob"]);
    expect(outcome.ranking.map(r => r.playerId)).toEqual(["bob", "ana"]);
    expect(outcome.values).toBeNull();
    expect(outcome.piles).toBeNull();
  });

  it("crowns the lowest total when that is how the game is won", () => {
    const outcome = totalOutcome(scores, { type: "lowest" }, null);

    expect(outcome.winners).toEqual(["ana"]);
    expect(outcome.ranking.map(r => r.playerId)).toEqual(["ana", "bob"]);
  });

  it("reads an unscored game highest-first", () => {
    const outcome = totalOutcome(scores, null, null);

    expect(outcome.winners).toEqual(["bob"]);
  });

  it("lets the table name a winner over the leader", () => {
    const outcome = totalOutcome(scores, { type: "highest" }, id("ana"));

    expect(outcome.winners).toEqual(["ana"]);
  });

  it("names nobody when the table finished level", () => {
    const outcome = totalOutcome(
      [
        { playerId: id("ana"), score: 7 },
        { playerId: id("bob"), score: 7 },
      ],
      { type: "highest" },
      null,
    );

    expect(outcome.winners).toEqual([]);
  });
});

describe("inTeams", () => {
  // The 21/12 night: Yannou + Lulu against Lucie + Rémi.
  const seats = [
    { playerId: id("yannou"), team: 1 },
    { playerId: id("lucie"), team: 2 },
    { playerId: id("lulu"), team: 1 },
    { playerId: id("remi"), team: 2 },
  ];
  const night = (scores: number[]) =>
    totalOutcome(
      seats.map((s, i) => ({ playerId: s.playerId, score: scores[i] })),
      { type: "highest" },
      null,
    );

  it("team outcome sums members and crowns the whole team", () => {
    const outcome = inTeams(night([105, 78, 62, 53]), seats, "highest");

    expect(outcome.winners).toEqual(["yannou", "lulu"]);
    expect(outcome.teams).toEqual([
      { team: 1, members: ["yannou", "lulu"], total: 167, rank: 1 },
      { team: 2, members: ["lucie", "remi"], total: 131, rank: 2 },
    ]);
    expect(outcome.contenders).toBeUndefined();
  });

  it("tied teams all win, no tie-break", () => {
    // Individually level at the top too — a classic party would ask.
    const level = night([60, 60, 40, 40]);
    expect(level.winners).toEqual([]);

    const outcome = inTeams(level, seats, "highest");

    expect([...outcome.winners].sort()).toEqual(
      ["lucie", "lulu", "remi", "yannou"].sort(),
    );
    expect(outcome.teams?.map(t => [t.total, t.rank])).toEqual([
      [100, 1],
      [100, 1],
    ]);
  });

  it("drops the contenders of a laddered game and reads lowest-first", () => {
    const outcome = inTeams(
      { ...night([10, 20, 30, 5]), contenders: [id("yannou")] },
      seats,
      "lowest",
    );

    expect(outcome.contenders).toBeUndefined();
    expect(outcome.winners).toEqual(["lucie", "remi"]);
    expect(outcome.teams?.map(t => [t.team, t.rank])).toEqual([
      [2, 1],
      [1, 2],
    ]);
  });

  it("leaves a party with a seat on no team as it was", () => {
    const outcome = night([105, 78, 62, 53]);

    expect(
      inTeams(
        outcome,
        [...seats.slice(0, 3), { playerId: id("remi"), team: null }],
        "highest",
      ),
    ).toBe(outcome);
  });
});

describe("teamResult", () => {
  it("counts a score not yet typed as zero", () => {
    expect(
      teamResult(
        [
          { playerId: id("a"), score: 3 },
          { playerId: id("b"), score: null },
        ],
        [
          { playerId: id("a"), team: 1 },
          { playerId: id("b"), team: 2 },
        ],
        "highest",
      )?.winners,
    ).toEqual(["a"]);
  });
});

describe("climbInTeams", () => {
  const seats = [
    { playerId: id("yannou"), team: 1 },
    { playerId: id("lucie"), team: 2 },
    { playerId: id("lulu"), team: 1 },
    { playerId: id("remi"), team: 2 },
  ];
  // A climb (Phase 10): the fewest points only separate climbers, so the raw
  // points are no way to rank teams — whoever the climb crowns is.
  const climb = (
    winners: string[],
    contenders?: string[],
    remi: number = 20,
  ) => ({
    ...totalOutcome(
      [
        { playerId: id("yannou"), score: 90 },
        { playerId: id("lucie"), score: 10 },
        { playerId: id("lulu"), score: 90 },
        { playerId: id("remi"), score: remi },
      ],
      { type: "lowest" },
      null,
    ),
    winners: winners.map(id),
    ...(contenders ? { contenders: contenders.map(id) } : {}),
  });

  it("crowns the whole team of the climber the climb crowned", () => {
    const outcome = climbInTeams(climb(["yannou"]), seats, "lowest");

    expect(outcome.winners).toEqual(["yannou", "lulu"]);
    // First place to the crowned team, though its points are the most.
    expect(outcome.teams?.map(t => [t.team, t.rank])).toEqual([
      [1, 1],
      [2, 2],
    ]);
    expect(outcome.contenders).toBeUndefined();
  });

  it("level climbers from two teams share the win, no tie-break", () => {
    const outcome = climbInTeams(
      climb([], ["yannou", "remi"], 90),
      seats,
      "lowest",
    );

    expect(outcome.winners).toEqual(["yannou", "lucie", "lulu", "remi"]);
    expect(outcome.teams?.every(t => t.rank === 1)).toBe(true);
  });

  it("leaves out a climber as high as the level ones, on more points", () => {
    const outcome = climbInTeams(
      climb([], ["yannou", "lulu", "remi"], 95),
      seats,
      "lowest",
    );

    expect(outcome.winners).toEqual(["yannou", "lulu"]);
    expect(outcome.teams?.map(t => [t.team, t.rank])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it("falls back on the team totals when the climb crowned nobody", () => {
    const outcome = climb([]);

    expect(climbInTeams(outcome, seats, "lowest")).toEqual(
      inTeams(outcome, seats, "lowest"),
    );
  });

  it("leaves a table with an unteamed seat as the climb read it", () => {
    const outcome = climb(["yannou"]);
    const unteamed = seats.map((s, i) => (i === 0 ? { ...s, team: null } : s));

    expect(climbInTeams(outcome, unteamed, "lowest")).toEqual(outcome);
  });
});

describe("settledRanking", () => {
  const level = totalOutcome(
    [
      { playerId: id("ana"), score: 15 },
      { playerId: id("bob"), score: 15 },
      { playerId: id("cleo"), score: 4 },
    ],
    { type: "highest" },
    null,
  );
  const placesFor = (winners: PlayerId[]) =>
    settledRanking({ ...level, winners }, "highest").map(r => [
      r.playerId,
      r.rank,
    ]);

  it("drops the co-leader who lost the tie-break to 2nd", () => {
    expect(placesFor([id("bob")])).toEqual([
      ["bob", 1],
      ["ana", 2],
      ["cleo", 3],
    ]);
  });

  it("keeps level leaders 1st together on a shared victory", () => {
    expect(placesFor([id("ana"), id("bob")])).toEqual([
      ["ana", 1],
      ["bob", 1],
      ["cleo", 3],
    ]);
  });
});
