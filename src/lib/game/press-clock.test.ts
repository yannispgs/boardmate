import { describe, expect, it } from "vitest";
import {
  adjusted,
  givenBackOnRefusal,
  movedSince,
  type PressDoubt,
  takenOff,
} from "./press-clock";

const doubt: PressDoubt = {
  at: { turn: 3, stage: 1, phase: 0 },
  cleared: { activeMs: 20_000, pausedMs: 6_000, pauses: 1 },
};

describe("adjusted", () => {
  it("gives a reading back on top of what has run since", () => {
    expect(
      adjusted({ activeMs: 2_000, pausedMs: 0, pauses: 0 }, doubt.cleared),
    ).toEqual({ activeMs: 22_000, pausedMs: 6_000, pauses: 1 });
  });

  it("never goes below nothing", () => {
    expect(
      adjusted(
        { activeMs: 2_000, pausedMs: 0, pauses: 0 },
        takenOff(doubt.cleared),
      ),
    ).toEqual({ activeMs: 0, pausedMs: 0, pauses: 0 });
  });
});

describe("givenBackOnRefusal", () => {
  const cleared = { activeMs: 25_000, pausedMs: 6_000, pauses: 1 };

  it("keeps only the time since the press that had been recorded", () => {
    expect(givenBackOnRefusal(cleared, doubt)).toEqual({
      activeMs: 5_000,
      pausedMs: 0,
      pauses: 0,
    });
  });

  it("gives nothing back when another phone moved the game", () => {
    expect(givenBackOnRefusal(cleared, null)).toBeNull();
  });
});

describe("movedSince", () => {
  it("stays put while the game does", () => {
    expect(movedSince(doubt, { turn: 3, stage: 1, phase: 0 })).toBe(false);
  });

  it.each([
    { turn: 4, stage: 1, phase: 0 },
    { turn: 3, stage: 2, phase: 0 },
    { turn: 3, stage: 1, phase: 1 },
  ])("sees the game move to $turn/$stage/$phase", now => {
    expect(movedSince(doubt, now)).toBe(true);
  });
});
