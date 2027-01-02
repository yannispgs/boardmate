import { describe, expect, it } from "vitest";

import type { PlayerId, PopulatedGame, StageSpec } from "@/lib/domain";
import { seasonSeats, seasonsOf, seasonToOpen } from "./seasons";

const ANA = "ana" as PlayerId;
const BEN = "ben" as PlayerId;

const STAGES: StageSpec = {
  label: "Tour",
  advance: "pass",
  single: true,
  seasons: ["Hiver", "Printemps", "Été", "Automne"],
};

/** A table of two, Ana up, reduced to what the seasons are read from. */
function table(
  seasons: [number | undefined, number | undefined],
  over: Partial<{
    stages: StageSpec | null;
    turnsBy: PlayerId[];
    passed: Array<{ playerId: PlayerId; stage: number }>;
    up: PlayerId | null;
  }> = {},
) {
  return {
    boardgame: { stages: over.stages === undefined ? STAGES : over.stages },
    players: [ANA, BEN].map((playerId, i) => ({
      playerId,
      season: seasons[i],
      player: { name: playerId.toUpperCase() },
    })),
    turns: (over.turnsBy ?? []).map(playerId => ({ playerId })),
    stagePasses: over.passed ?? [],
    stage: 1,
    currentPlayerId: over.up === undefined ? ANA : over.up,
  } as unknown as PopulatedGame;
}

describe("seasonsOf", () => {
  it("is empty for a game with no seasons, or no stages at all", () => {
    expect(seasonsOf(null)).toEqual([]);
    expect(seasonsOf({ label: "Génération", advance: "pass" })).toEqual([]);
    expect(seasonsOf(STAGES)).toHaveLength(4);
  });
});

describe("seasonSeats", () => {
  it("shows nothing for a game with no seasons", () => {
    expect(seasonSeats(table([1, 1], { stages: null }))).toEqual([]);
  });

  it("gives every seat its own season and its own number of turns", () => {
    const seats = seasonSeats(table([3, 2], { turnsBy: [ANA, BEN, ANA] }));

    expect(seats).toEqual([
      {
        id: ANA,
        name: "ANA",
        season: 3,
        seasonLabel: "Été",
        // Two recorded, and the one being played.
        turns: 3,
        up: true,
        passed: false,
      },
      {
        id: BEN,
        name: "BEN",
        season: 2,
        seasonLabel: "Printemps",
        turns: 1,
        up: false,
        passed: false,
      },
    ]);
  });

  it("reads a seat with no season yet as the first one", () => {
    expect(seasonSeats(table([undefined, 1]))[0].seasonLabel).toBe("Hiver");
  });

  it("never reads past the last season", () => {
    expect(seasonSeats(table([9, 1]))[0]).toMatchObject({
      season: 4,
      seasonLabel: "Automne",
    });
  });

  it("tells who has passed this stage, and not an earlier one", () => {
    const seats = seasonSeats(
      table([4, 4], {
        passed: [
          { playerId: BEN, stage: 1 },
          { playerId: ANA, stage: 0 },
        ],
      }),
    );

    expect(seats.map(s => s.passed)).toEqual([false, true]);
  });
});

describe("seasonToOpen", () => {
  it("is the one after the season of the player up", () => {
    expect(seasonToOpen(table([2, 4]))).toBe(3);
    expect(seasonToOpen(table([4, 2], { up: BEN }))).toBe(3);
  });

  it("is none in the last season, where passing is what is left", () => {
    expect(seasonToOpen(table([4, 1]))).toBeNull();
  });

  it("is none when nobody is up, or the game has no seasons", () => {
    expect(seasonToOpen(table([1, 1], { up: null }))).toBeNull();
    expect(seasonToOpen(table([1, 1], { stages: null }))).toBeNull();
  });
});
