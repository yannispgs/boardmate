import { describe, expect, it } from "vitest";
import type { PlayerId, PopulatedGame } from "@/lib/domain";
import { heldSeconds, shownTurn } from "./shown-turn";

describe("shownTurn", () => {
  const at = { turn: 4, stage: 2, phase: 1 };

  it("names the player up", () => {
    const currentPlayer = {
      id: "p1" as PlayerId,
    } as PopulatedGame["currentPlayer"];

    expect(shownTurn({ ...at, currentPlayer })).toEqual({
      ...at,
      playerId: "p1",
    });
  });

  it("names nobody when nobody is up", () => {
    expect(shownTurn({ ...at, currentPlayer: null })).toEqual({
      ...at,
      playerId: null,
    });
  });
});

describe("heldSeconds", () => {
  const phaseTimes = [
    { stage: 1, phaseKey: "play", durationS: 90, laps: null },
    { stage: 2, phaseKey: "bets", durationS: 30, laps: null },
    { stage: 2, phaseKey: "play", durationS: 60, laps: null },
  ] as PopulatedGame["phaseTimes"];

  it("reads the phase of the stage being played", () => {
    expect(heldSeconds({ stage: 2, phaseTimes }, "play")).toBe(60);
  });

  it("is zero for a phase nothing was banked for", () => {
    expect(heldSeconds({ stage: 3, phaseTimes }, "play")).toBe(0);
  });
});
