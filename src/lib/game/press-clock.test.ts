import { describe, expect, it } from "vitest";
import {
  adjusted,
  type ClockReading,
  correctedDoubt,
  givenBackOnRefusal,
  movedSince,
  type PressDoubt,
  takenOff,
} from "./press-clock";

const failed: ClockReading = { activeMs: 20_000, pausedMs: 6_000, pauses: 1 };
const doubt: PressDoubt = {
  at: { turn: 3, stage: 1, phase: 0 },
  cleared: failed,
};

describe("adjusted", () => {
  it("gives a reading back on top of what has run since", () => {
    expect(
      adjusted({ activeMs: 2_000, pausedMs: 0, pauses: 0 }, failed),
    ).toEqual({ activeMs: 22_000, pausedMs: 6_000, pauses: 1 });
  });

  it("never goes below nothing", () => {
    expect(
      adjusted({ activeMs: 2_000, pausedMs: 0, pauses: 0 }, takenOff(failed)),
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

  it("gives it all back when the press before was known to be recorded", () => {
    expect(givenBackOnRefusal(cleared, { ...doubt, cleared: null })).toEqual(
      cleared,
    );
  });
});

describe("correctedDoubt", () => {
  it.each([
    { byMs: 30_000, activeMs: 50_000 },
    { byMs: -5_000, activeMs: 15_000 },
  ])("moves the time in doubt by $byMs ms", ({ byMs, activeMs }) => {
    expect(correctedDoubt(doubt, byMs)).toEqual({
      ...doubt,
      cleared: { ...failed, activeMs },
    });
  });

  it("takes nothing off once corrected below nothing, and can be put back", () => {
    const below = correctedDoubt(doubt, -30_000);
    const clock = { activeMs: 30_000, pausedMs: 6_000, pauses: 1 };

    expect(givenBackOnRefusal(clock, below)?.activeMs).toBe(30_000);
    expect(correctedDoubt(below, 30_000)).toEqual(doubt);
  });

  it("leaves alone a press that is not in doubt", () => {
    const recorded = { ...doubt, cleared: null };

    expect(correctedDoubt(null, 30_000)).toBeNull();
    expect(correctedDoubt(recorded, 30_000)).toBe(recorded);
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
