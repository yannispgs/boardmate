import { describe, expect, it } from "vitest";

import type { NextPhase } from "@/lib/domain";
import { generationTurn, lapTurn, scheduledTurn, seatPlayer } from "./rotation";

const seats = [{ player_id: "p1" }, { player_id: "p2" }];

describe("seatPlayer", () => {
  it("names whoever sits at the seat", () => {
    expect(seatPlayer(seats, 1)).toBe("p2");
  });

  it("names nobody when no seat is up, or one out of range", () => {
    expect(seatPlayer(seats, null)).toBeNull();
    expect(seatPlayer(seats, 2)).toBeNull();
  });
});

describe("lapTurn", () => {
  const next = { turn: 4, round: 2, seatIndex: 1 };

  it("hands the turn to the next seat, the stage left alone", () => {
    expect(lapTurn({ stage: 3 }, seats, next, false)).toEqual({
      turn: 4,
      round: 2,
      stage: 3,
      playerId: "p2",
    });
  });

  it("seats nobody on a simultaneous game", () => {
    expect(lapTurn({ stage: 3 }, seats, next, true).playerId).toBeNull();
  });
});

describe("scheduledTurn", () => {
  // Two manches of two laps each.
  const calendar = [2, 2];

  it("reads the stage off the calendar, everyone playing once per lap", () => {
    expect(
      scheduledTurn(seats, { turn: 3, round: 2 }, calendar, false),
    ).toEqual({ turn: 3, round: 2, stage: 1, playerId: "p1" });
  });

  it("counts one shared turn per lap on a simultaneous game, seating nobody", () => {
    expect(scheduledTurn(seats, { turn: 3, round: 3 }, calendar, true)).toEqual(
      {
        turn: 3,
        round: 3,
        stage: 2,
        playerId: null,
      },
    );
  });
});

describe("generationTurn", () => {
  const table = [...seats, { player_id: "p3" }];
  const production: NextPhase = { index: 2, stageEnds: false };
  const rotation = {
    passing: false,
    single: false,
    phaseOut: undefined,
    phaseKey: undefined,
  };

  /** Turn 7 of generation 1, `player` up. */
  const up = (player: string | null) => ({
    turn: 7,
    round: 1,
    stage: 1,
    phase: 1,
    current_player_id: player,
  });

  it("hands over to the next player still in", () => {
    expect(generationTurn(up("p1"), table, ["p2"], rotation)).toEqual({
      turn: 8,
      round: 1,
      stage: 1,
      phase: 1,
      playerId: "p3",
      closedPhase: null,
    });
  });

  it("counts the pass being made, which is not recorded yet", () => {
    const passing = { ...rotation, passing: true };

    // p1 steps out with p3 already out: p2 plays, and would play again.
    expect(generationTurn(up("p1"), table, ["p3"], passing).playerId).toBe(
      "p2",
    );
    expect(
      generationTurn(up("p2"), table, ["p1", "p3"], rotation).playerId,
    ).toBe("p2");
  });

  it("opens the next generation on the last pass, everybody back in", () => {
    expect(
      generationTurn(up("p1"), table, ["p2", "p3"], {
        ...rotation,
        passing: true,
      }),
    ).toEqual({
      turn: 8,
      round: 2,
      stage: 2,
      phase: 1,
      playerId: "p2",
      closedPhase: null,
    });
  });

  it("closes the phase on the last pass when there is more to play", () => {
    const last = { ...rotation, passing: true, phaseOut: production };

    expect(
      generationTurn(up("p1"), table, ["p2", "p3"], {
        ...last,
        phaseKey: "projects",
      }),
    ).toEqual({
      turn: 8,
      round: 1,
      stage: 1,
      phase: 2,
      playerId: null,
      closedPhase: "projects",
    });
    // A phase nobody named is closed, with nothing to bank it under.
    expect(
      generationTurn(up("p1"), table, ["p2", "p3"], last).closedPhase,
    ).toBeNull();
  });

  it("banks the turns' phase as the generation rolls over, when it is the last", () => {
    expect(
      generationTurn(up("p1"), table, ["p2", "p3"], {
        passing: true,
        single: false,
        phaseOut: { index: 0, stageEnds: true },
        phaseKey: "projects",
      }),
    ).toMatchObject({ stage: 2, closedPhase: "projects" });
  });

  it("leaves the turns' phase without banking it again when nobody was up", () => {
    expect(
      generationTurn(up(null), table, ["p1", "p2", "p3"], {
        ...rotation,
        phaseOut: production,
        phaseKey: "projects",
      }),
    ).toMatchObject({ phase: 2, playerId: null, closedPhase: null });
  });

  it("closes no phase while somebody is still in", () => {
    expect(
      generationTurn(up("p1"), table, ["p2"], {
        passing: true,
        single: false,
        phaseOut: production,
        phaseKey: "projects",
      }),
    ).toMatchObject({ phase: 1, playerId: "p3", closedPhase: null });
  });

  it("never opens a second generation on a game played as one", () => {
    expect(
      generationTurn(up("p1"), table, ["p2", "p3"], {
        ...rotation,
        passing: true,
        single: true,
      }),
    ).toMatchObject({ stage: 1, playerId: null });
  });
});
