import { describe, expect, it } from "vitest";

import {
  DURATION_STYLE,
  figureStanding,
  NUMBER_STYLE,
  rankAmong,
} from "./figure-standing";

describe("rankAmong", () => {
  it("has no rank to give on a first party", () => {
    expect(rankAmong([], 12)).toBeNull();
  });

  it("counts from the top when that end is the nearer one", () => {
    expect(rankAmong([10, 20, 30, 40, 50], 45)).toEqual({
      end: "top",
      place: 2,
      total: 6,
    });
  });

  it("counts from the bottom when that end is the nearer one", () => {
    expect(rankAmong([10, 20, 30, 40, 50], 15)).toEqual({
      end: "bottom",
      place: 2,
      total: 6,
    });
  });

  it("names a new highest and a new lowest the first of their end", () => {
    expect(rankAmong([10, 20], 99)).toEqual({
      end: "top",
      place: 1,
      total: 3,
    });
    expect(rankAmong([10, 20], 1)).toEqual({
      end: "bottom",
      place: 1,
      total: 3,
    });
  });

  it("shares the better rank between ties", () => {
    // Level with the record: first, as the party that set it.
    expect(rankAmong([10, 20, 30], 30)).toEqual({
      end: "top",
      place: 1,
      total: 4,
    });
    expect(rankAmong([10, 20, 20, 30, 40], 20)).toEqual({
      end: "bottom",
      place: 2,
      total: 6,
    });
  });

  it("counts a figure in the very middle from the top", () => {
    expect(rankAmong([10, 30], 20)).toEqual({
      end: "top",
      place: 2,
      total: 3,
    });
  });

  it("calls neither end when every party matched tonight", () => {
    expect(rankAmong([7, 7], 7)).toEqual({
      end: "level",
      place: 1,
      total: 3,
    });
  });
});

describe("figureStanding", () => {
  it("says nothing without a past party", () => {
    expect(figureStanding([], 12, NUMBER_STYLE)).toEqual({
      gauge: null,
      delta: null,
      rank: null,
    });
  });

  it("reads the gap against the average of the past parties", () => {
    const standing = figureStanding([10, 20], 27, NUMBER_STYLE);

    expect(standing.delta).toEqual({ direction: "above", text: "+12" });
    expect(standing.gauge?.fill).toBe(1);
    expect(standing.rank).toEqual({ end: "top", place: 1, total: 3 });
  });

  it("keeps one decimal only when there is one", () => {
    expect(figureStanding([10, 11], 8, NUMBER_STYLE).delta?.text).toBe("−2.5");
  });

  it("writes a gap between durations as a duration", () => {
    expect(figureStanding([600, 660], 720, DURATION_STYLE).delta).toEqual({
      direction: "above",
      text: "+1:30",
    });
  });

  // 60.2 s and 60.4 s both read « 1:00 »: ranking one above the other would
  // contradict the screen.
  it("ties two figures that read the same", () => {
    expect(figureStanding([60.4, 10], 60.2, DURATION_STYLE).rank).toEqual({
      end: "top",
      place: 1,
      total: 3,
    });
  });

  // 30.4 s against 30.2 s: a full bar would say « le plus long » of a party the
  // rank calls level.
  it("measures the bar and the gap on what the screen shows", () => {
    const standing = figureStanding([30.2], 30.4, DURATION_STYLE);

    expect(standing.gauge?.fill).toBe(0.5);
    expect(standing.delta?.direction).toBe("level");
    expect(standing.rank?.end).toBe("level");
  });
});

describe("NUMBER_STYLE", () => {
  it("writes one decimal at most", () => {
    expect(NUMBER_STYLE.format(12)).toBe("12");
    expect(NUMBER_STYLE.format(12.46)).toBe("12.5");
    expect(NUMBER_STYLE.format(-3)).toBe("-3");
  });
});
