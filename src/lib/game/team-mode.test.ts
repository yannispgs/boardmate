import { describe, expect, it } from "vitest";

import type { PlayerId, TeamFormat } from "@/lib/domain";
import {
  alternateSeats,
  formatFor,
  isAlternating,
  rotateSeats,
  splitByMode,
  teamLabel,
  teamsAreValid,
  teamTotals,
  teamWinners,
} from "./team-mode";

const id = (name: string) => name as PlayerId;
const [y, l, lu, r] = [id("y"), id("l"), id("lu"), id("r")];
const symbiose: TeamFormat[] = [{ players: 4, teams: 2, alternateSeats: true }];
const game = [
  { playerId: y, team: 1, score: 105 },
  { playerId: l, team: 2, score: 78 },
  { playerId: lu, team: 1, score: 62 },
  { playerId: r, team: 2, score: 53 },
];

describe("formatFor", () => {
  it("finds the format for the player count", () => {
    expect(formatFor(symbiose, 4)).toEqual(symbiose[0]);
    expect(formatFor(symbiose, 3)).toBeNull();
    expect(formatFor(null, 4)).toBeNull();
  });
});

describe("teamsAreValid", () => {
  it("requires equal teams numbered 1..n", () => {
    const f = symbiose[0];
    expect(teamsAreValid(f, [1, 2, 1, 2])).toBe(true);
    expect(teamsAreValid(f, [1, 1, 1, 2])).toBe(false);
    expect(teamsAreValid(f, [1, 2, 3, 1])).toBe(false);
    expect(teamsAreValid(f, [1, 2, 1])).toBe(false);
    expect(teamsAreValid(f, [0, 1, 0, 1])).toBe(false);
    expect(teamsAreValid(f, [1, 3, 1, 3])).toBe(false);
  });
});

describe("alternateSeats", () => {
  it("leaves an alternating table unchanged", () => {
    expect(alternateSeats([y, l, lu, r], [1, 2, 1, 2])).toEqual({
      playerIds: [y, l, lu, r],
      teams: [1, 2, 1, 2],
    });
  });
  it("interleaves grouped teams", () => {
    expect(alternateSeats([y, lu, l, r], [1, 1, 2, 2])).toEqual({
      playerIds: [y, l, lu, r],
      teams: [1, 2, 1, 2],
    });
  });
  it("throws on unequal teams", () => {
    expect(() => alternateSeats([y, l, lu], [1, 2, 1])).toThrow();
  });
  it("handles three teams", () => {
    expect(
      alternateSeats(
        [id("a"), id("b"), id("c"), id("d"), id("e"), id("f")],
        [1, 1, 2, 2, 3, 3],
      ).teams,
    ).toEqual([1, 2, 3, 1, 2, 3]);
  });
});

describe("isAlternating / rotateSeats", () => {
  it("stays alternating under any rotation", () => {
    for (let first = 0; first < 4; first++) {
      expect(isAlternating(rotateSeats([1, 2, 1, 2], first))).toBe(true);
    }
  });
  it("detects neighbours of the same team", () => {
    expect(isAlternating([1, 1, 2, 2])).toBe(false);
  });
  it("rotates so that first comes first", () => {
    expect(rotateSeats(["a", "b", "c"], 1)).toEqual(["b", "c", "a"]);
  });
});

describe("teamTotals / teamWinners", () => {
  it("sums by team", () => {
    expect(teamTotals(game)).toEqual([
      { team: 1, members: [y, lu], total: 167 },
      { team: 2, members: [l, r], total: 131 },
    ]);
  });
  it("picks winning members", () => {
    expect(teamWinners(teamTotals(game), "highest")).toEqual([y, lu]);
    expect(teamWinners(teamTotals(game), "lowest")).toEqual([l, r]);
  });
  it("lets everyone win on a tie", () => {
    const tied = game.map((p, i) => ({ ...p, score: [60, 50, 40, 50][i] }));
    expect(teamWinners(teamTotals(tied), "highest")).toEqual([y, lu, l, r]);
  });
  it("counts null as 0", () => {
    const t = teamTotals([{ playerId: y, team: 1, score: null }]);
    expect(t[0].total).toBe(0);
  });
  it("returns nobody without teams", () => {
    expect(teamWinners([], "highest")).toEqual([]);
  });
});

describe("teamLabel / splitByMode", () => {
  it("joins names", () => {
    expect(teamLabel(["Lulu", "Yannou"])).toBe("Lulu + Yannou");
  });
  it("splits without loss", () => {
    const recs = [
      { mode: "classic" as const, n: 1 },
      { mode: "teams" as const, n: 2 },
      { mode: "classic" as const, n: 3 },
    ];
    const s = splitByMode(recs);
    expect(s.individual.map(x => x.n)).toEqual([1, 3]);
    expect(s.individual.every(x => x.mode === "classic")).toBe(true);
    expect(s.teams.map(x => x.n)).toEqual([2]);
  });
});
