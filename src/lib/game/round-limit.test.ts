import { describe, expect, it } from "vitest";
import {
  parseRoundLimitByPlayers,
  roundLimitFor,
  roundLimitsFromInputs,
  roundLimitTables,
} from "./round-limit";

describe("roundLimitFor", () => {
  const game = { roundLimit: 12, roundLimitByPlayers: { 2: 10, 3: 9 } };

  it("plays the count set for that many players", () => {
    expect(roundLimitFor(game, 2)).toBe(10);
    expect(roundLimitFor(game, 3)).toBe(9);
  });

  it("falls back on the single count otherwise", () => {
    expect(roundLimitFor(game, 4)).toBe(12);
    expect(roundLimitFor({ ...game, roundLimit: null }, 5)).toBeNull();
  });

  it("can give a length to a game open-ended at other tables", () => {
    expect(
      roundLimitFor({ roundLimit: null, roundLimitByPlayers: { 2: 8 } }, 2),
    ).toBe(8);
  });
});

describe("parseRoundLimitByPlayers", () => {
  it("reads counts keyed by number of players", () => {
    expect(parseRoundLimitByPlayers({ "2": 10, "3": 9 })).toEqual({
      2: 10,
      3: 9,
    });
  });

  it("drops what is not a whole positive count for a whole table", () => {
    expect(
      parseRoundLimitByPlayers({ "2": 0, "3": 2.5, x: 4, "0": 3, "4": "8" }),
    ).toEqual({});
    expect(parseRoundLimitByPlayers(null)).toEqual({});
    expect(parseRoundLimitByPlayers([1, 2])).toEqual({});
  });
});

describe("roundLimitTables", () => {
  it("offers every table the box allows", () => {
    expect(roundLimitTables(2, 5, [])).toEqual([2, 3, 4, 5]);
  });

  it("keeps a count stored outside the box in sight", () => {
    expect(roundLimitTables(2, 4, [5])).toEqual([2, 3, 4, 5]);
    expect(roundLimitTables(null, 4, [2])).toEqual([2]);
    expect(roundLimitTables(2, 2, [2])).toEqual([2]);
  });

  it("offers nothing for a single table, an unknown box or a huge one", () => {
    expect(roundLimitTables(2, 2, [])).toEqual([]);
    expect(roundLimitTables(null, null, [])).toEqual([]);
    expect(roundLimitTables(1, 20, [])).toEqual([]);
    expect(roundLimitTables(4, 2, [])).toEqual([]);
  });
});

describe("roundLimitsFromInputs", () => {
  it("keeps the whole positive counts typed, and drops the rest", () => {
    expect(
      roundLimitsFromInputs({ 2: "10", 3: "", 4: " 8 ", 5: "0", 6: "2.5" }),
    ).toEqual({ 2: 10, 4: 8 });
  });
});
