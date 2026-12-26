import { describe, expect, it } from "vitest";

import { lapTurn, scheduledTurn, seatPlayer } from "./rotation";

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
