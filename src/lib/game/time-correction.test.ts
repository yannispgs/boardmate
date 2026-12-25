import { describe, expect, it } from "vitest";

import type {
  GameStage,
  GameTurn,
  GameTurnId,
  PhaseSpec,
  PhaseTime,
  StageSpec,
} from "@/lib/domain";

import {
  correctTotal,
  correctTurns,
  localInputOf,
  parseClock,
  partyPlayTime,
  retimedTurn,
  shiftedDates,
  timeCorrectable,
  turnPlace,
} from "./time-correction";

function turn(
  id: string,
  durationS: number,
  extra: Partial<GameTurn> = {},
): GameTurn {
  return {
    id: id as GameTurnId,
    gameId: "g" as GameTurn["gameId"],
    playerId: null,
    blockedById: null,
    waitedS: 0,
    round: 1,
    turnNo: 1,
    stage: null,
    durationS,
    pauseCount: 0,
    pauseDurationS: 0,
    overtimeS: 0,
    ...extra,
  };
}

const PHASES = [
  { key: "draft", label: "Draft", clock: "stopwatch" },
  { key: "projects", label: "Projets", clock: "turnTimer" },
] as unknown as PhaseSpec[];

function party(
  turns: GameTurn[],
  phaseTimes: PhaseTime[] = [],
  phases: PhaseSpec[] | null = null,
) {
  return {
    turns,
    phaseTimes,
    boardgame: { phases } as Parameters<typeof partyPlayTime>[0]["boardgame"],
  };
}

describe("timeCorrectable", () => {
  it("offers a party that recorded its turns", () => {
    expect(timeCorrectable({ turns: [turn("a", 60)] })).toBe(true);
  });

  it("offers nothing on a party added after the fact", () => {
    expect(timeCorrectable({ turns: [] })).toBe(false);
  });
});

describe("partyPlayTime", () => {
  it("adds the phases played outside the turns, not the turn phase", () => {
    const game = party(
      [turn("a", 60), turn("b", 40)],
      [
        { stage: 1, phaseKey: "draft", durationS: 30 },
        { stage: 1, phaseKey: "projects", durationS: 120 },
      ],
      PHASES,
    );

    expect(partyPlayTime(game)).toBe(130);
  });
});

describe("retimedTurn", () => {
  it("takes the time cut off the overtime first", () => {
    const t = turn("a", 300, { overtimeS: 120 });

    expect(retimedTurn(t, 200)).toEqual({
      id: "a",
      durationS: 200,
      overtimeS: 20,
    });
    expect(retimedTurn(t, 100).overtimeS).toBe(0);
  });

  it("lengthens the overtime of a turn that had run over", () => {
    expect(retimedTurn(turn("a", 300, { overtimeS: 60 }), 400).overtimeS).toBe(
      160,
    );
  });

  it("adds no overtime to a turn that was in time", () => {
    expect(retimedTurn(turn("a", 60), 600).overtimeS).toBe(0);
  });

  it("rounds to the second and refuses a negative length", () => {
    expect(retimedTurn(turn("a", 60), 12.6).durationS).toBe(13);
    expect(retimedTurn(turn("a", 60), -5).durationS).toBe(0);
  });
});

describe("correctTurns", () => {
  it("writes only the turns whose length changes", () => {
    const game = party([turn("a", 60), turn("b", 40), turn("c", 50)]);
    const fix = correctTurns(
      game,
      new Map([
        ["a" as GameTurnId, 60],
        ["b" as GameTurnId, 30],
      ]),
    );

    expect(fix).toEqual({
      turns: [{ id: "b", durationS: 30, overtimeS: 0 }],
      phases: [],
    });
  });

  it("moves the turn phase's row of the same generation by as much", () => {
    const game = party(
      [turn("a", 60, { stage: 1 }), turn("b", 2000, { stage: 2 })],
      [
        { stage: 1, phaseKey: "projects", durationS: 70 },
        { stage: 2, phaseKey: "projects", durationS: 2010 },
        { stage: 2, phaseKey: "draft", durationS: 30 },
      ],
      PHASES,
    );

    const fix = correctTurns(game, new Map([["b" as GameTurnId, 100]]));

    expect(fix.phases).toEqual([
      { stage: 2, phaseKey: "projects", durationS: 110 },
    ]);
  });

  it("reads a turn with no generation as the first", () => {
    const game = party(
      [turn("a", 60)],
      [{ stage: 1, phaseKey: "projects", durationS: 60 }],
      PHASES,
    );

    expect(
      correctTurns(game, new Map([["a" as GameTurnId, 90]])).phases,
    ).toEqual([{ stage: 1, phaseKey: "projects", durationS: 90 }]);
  });
});

describe("correctTotal", () => {
  it("leaves alone the phase rows of a game that no longer declares phases", () => {
    const game = party(
      [turn("a", 60), turn("b", 60)],
      [{ stage: 1, phaseKey: "draft", durationS: 100 }],
      null,
    );
    const fix = correctTotal(game, 240);

    expect(fix.phases).toEqual([]);
    expect(fix.turns.map(t => t.durationS)).toEqual([120, 120]);
  });

  it("stretches every turn by the same factor", () => {
    const game = party([turn("a", 60), turn("b", 30)]);

    expect(correctTotal(game, 180).turns).toEqual([
      { id: "a", durationS: 120, overtimeS: 0 },
      { id: "b", durationS: 60, overtimeS: 0 },
    ]);
  });

  it("lands exactly on the total, the remainder on the longest turn", () => {
    const game = party([turn("a", 10), turn("b", 10), turn("c", 11)]);
    const fix = correctTotal(game, 20);

    expect(fix.turns.reduce((sum, t) => sum + t.durationS, 0)).toBe(20);
    expect(fix.turns.find(t => t.id === "c")?.durationS).toBe(8);
  });

  it("shrinks the phases outside the turns too, the turn phase following its turns", () => {
    const game = party(
      [turn("a", 60, { stage: 1 }), turn("b", 40, { stage: 1 })],
      [
        { stage: 1, phaseKey: "draft", durationS: 100 },
        { stage: 1, phaseKey: "projects", durationS: 110 },
      ],
      PHASES,
    );

    const fix = correctTotal(game, 100);

    expect(fix.turns).toEqual([
      { id: "a", durationS: 30, overtimeS: 0 },
      { id: "b", durationS: 20, overtimeS: 0 },
    ]);
    expect(fix.phases).toEqual([
      { stage: 1, phaseKey: "projects", durationS: 60 },
      { stage: 1, phaseKey: "draft", durationS: 50 },
    ]);
    expect(
      partyPlayTime({
        ...game,
        turns: game.turns.map(t => ({
          ...t,
          ...fix.turns.find(f => f.id === t.id),
        })),
        phaseTimes: [
          { stage: 1, phaseKey: "draft", durationS: 50 },
          { stage: 1, phaseKey: "projects", durationS: 60 },
        ],
      }),
    ).toBe(100);
  });

  it("changes nothing when the total is already right", () => {
    expect(correctTotal(party([turn("a", 60)]), 60)).toEqual({
      turns: [],
      phases: [],
    });
  });

  it("changes nothing on a party with no turn or no time", () => {
    expect(
      correctTotal(
        party([], [{ stage: 1, phaseKey: "draft", durationS: 30 }], PHASES),
        60,
      ),
    ).toEqual({ turns: [], phases: [] });
    expect(correctTotal(party([turn("a", 0)]), 60)).toEqual({
      turns: [],
      phases: [],
    });
  });
});

describe("shiftedDates", () => {
  it("moves the launch and the end by as much as the start", () => {
    expect(
      shiftedDates(
        {
          startedAt: "2026-12-20T20:00:00.000Z",
          playStartedAt: "2026-12-20T20:10:00.000Z",
          endedAt: "2026-12-20T21:30:00.000Z",
        },
        new Date("2026-12-19T19:00:00.000Z"),
      ),
    ).toEqual({
      startedAt: "2026-12-19T19:00:00.000Z",
      playStartedAt: "2026-12-19T19:10:00.000Z",
      endedAt: "2026-12-19T20:30:00.000Z",
    });
  });

  it("leaves a missing date missing", () => {
    expect(
      shiftedDates(
        {
          startedAt: "2026-12-20T20:00:00.000Z",
          playStartedAt: null,
          endedAt: null,
        },
        new Date("2026-12-21T20:00:00.000Z"),
      ),
    ).toEqual({
      startedAt: "2026-12-21T20:00:00.000Z",
      playStartedAt: null,
      endedAt: null,
    });
  });
});

describe("parseClock", () => {
  it("reads the clock as the screens print it", () => {
    expect(parseClock("1:05")).toBe(65);
    expect(parseClock("1:02:03")).toBe(3723);
    expect(parseClock(" 0:00 ")).toBe(0);
  });

  it("refuses a bare number, which could be seconds as well as minutes", () => {
    expect(parseClock("30")).toBeNull();
  });

  it("refuses what is no length", () => {
    expect(parseClock("")).toBeNull();
    expect(parseClock("1:75")).toBeNull();
    expect(parseClock("1:2:3:4")).toBeNull();
    expect(parseClock("-3")).toBeNull();
    expect(parseClock("1h30")).toBeNull();
  });
});

describe("localInputOf", () => {
  it("gives back the same minute once read as local time", () => {
    const iso = "2026-12-20T20:07:42.000Z";
    const local = localInputOf(iso);

    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(new Date(local).toISOString()).toBe("2026-12-20T20:07:00.000Z");
  });
});

describe("turnPlace", () => {
  it("names a plain lap « Tour »", () => {
    expect(turnPlace({ round: 7, stage: null }, null, [])).toBe("Tour 7");
  });

  it("names a game played as one generation by its own word and the round", () => {
    const stages = {
      label: "Tour",
      advance: "pass",
      single: true,
    } as StageSpec;

    expect(turnPlace({ round: 7, stage: 1 }, stages, [])).toBe("Tour 7");
  });

  it("names the generation, not the lap, on a game played in generations", () => {
    const stages = { label: "Génération", advance: "pass" } as StageSpec;

    expect(turnPlace({ round: 14, stage: 4 }, stages, [])).toBe("Génération 4");
    expect(turnPlace({ round: 1, stage: null }, stages, [])).toBe(
      "Génération 1",
    );
  });

  it("names the manche and its lap on a game played to a calendar", () => {
    const stages = { label: "Manche", advance: "schedule" } as StageSpec;
    const calendar = [8, 7, 6, 5].map(
      (turns, i) => ({ stage: i + 1, turns }) as GameStage,
    );

    expect(turnPlace({ round: 17, stage: null }, stages, calendar)).toBe(
      "Manche 3 · Tour 2",
    );
  });
});
