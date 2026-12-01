import { describe, expect, it } from "vitest";

import type { PlayerId, StageScore } from "@/lib/domain";

import {
  commonStage,
  extremeWording,
  type SharedExtreme,
  sharedExtreme,
} from "./shared-extreme";

const [A, B, C, D] = ["a", "b", "c", "d"] as PlayerId[];
const PLAYERS = [
  { playerId: A, name: "Ann" },
  { playerId: B, name: "Bob" },
  { playerId: C, name: "Cléo" },
  { playerId: D, name: "Dan" },
];

function score(playerId: PlayerId, stage: number, points: number): StageScore {
  return { playerId, stage, points };
}

const lowest = (points: number, than: number) => points < than;

describe("sharedExtreme", () => {
  it("names the one player who took the extreme", () => {
    expect(
      sharedExtreme(
        PLAYERS,
        [score(A, 1, -5), score(B, 1, -15), score(C, 2, 10)],
        lowest,
      ),
    ).toEqual({
      points: -15,
      who: [{ playerId: B, name: "Bob", stages: [1] }],
    });
  });

  it("names every player who tied for it, in seat order", () => {
    expect(
      sharedExtreme(
        PLAYERS,
        [score(B, 4, -5), score(A, 3, -5), score(B, 2, -5), score(C, 1, 10)],
        lowest,
      ),
    ).toEqual({
      points: -5,
      who: [
        { playerId: A, name: "Ann", stages: [3] },
        { playerId: B, name: "Bob", stages: [2, 4] },
      ],
    });
  });

  it("keeps quiet when most of the table took it", () => {
    expect(
      sharedExtreme(
        PLAYERS,
        [score(A, 3, -5), score(B, 4, -5), score(C, 4, -5), score(D, 4, 10)],
        lowest,
      ),
    ).toBeNull();
  });

  it("has nothing to say when nothing beat the bar", () => {
    expect(sharedExtreme(PLAYERS, [score(A, 1, 0)], lowest)).toBeNull();
    expect(sharedExtreme(PLAYERS, [], lowest)).toBeNull();
  });

  it("names a player who left the table last, with a question mark", () => {
    expect(
      sharedExtreme(
        PLAYERS,
        [score("z" as PlayerId, 1, -5), score(B, 2, -5)],
        lowest,
      ),
    ).toEqual({
      points: -5,
      who: [
        { playerId: B, name: "Bob", stages: [2] },
        { playerId: "z", name: "?", stages: [1] },
      ],
    });
  });
});

describe("commonStage", () => {
  it("is the manche everybody took the mark on", () => {
    expect(
      commonStage([
        { playerId: A, name: "Ann", stages: [4] },
        { playerId: B, name: "Bob", stages: [4] },
      ]),
    ).toBe(4);
  });

  it("is null when the mark was taken on several manches", () => {
    expect(
      commonStage([
        { playerId: A, name: "Ann", stages: [3] },
        { playerId: B, name: "Bob", stages: [4] },
      ]),
    ).toBeNull();
    expect(
      commonStage([{ playerId: A, name: "Ann", stages: [2, 4] }]),
    ).toBeNull();
  });
});

describe("extremeWording", () => {
  const VERB = ["a perdu", "ont perdu"] as const;
  const sentence = (who: SharedExtreme["who"]) => {
    const { names, said, where } = extremeWording(
      { points: 5, who },
      "donne",
      VERB,
    );

    return `${names.map(n => n.lead + n.name + n.note).join("")} ${said}${where}`;
  };

  it("names a lone taker with their manche", () => {
    expect(sentence([{ playerId: A, name: "Ann", stages: [3] }])).toBe(
      "Ann a perdu à la donne 3",
    );
  });

  it("joins two takers of one manche with « et »", () => {
    expect(
      sentence([
        { playerId: A, name: "Ann", stages: [4] },
        { playerId: B, name: "Bob", stages: [4] },
      ]),
    ).toBe("Ann et Bob ont perdu à la donne 4");
  });

  it("puts commas before the last « et » with three takers", () => {
    expect(
      sentence([
        { playerId: A, name: "Ann", stages: [2] },
        { playerId: B, name: "Bob", stages: [2] },
        { playerId: C, name: "Cléo", stages: [2] },
      ]),
    ).toBe("Ann, Bob et Cléo ont perdu à la donne 2");
  });

  it("gives each taker their own manches when they differ", () => {
    expect(
      sentence([
        { playerId: A, name: "Ann", stages: [2, 4] },
        { playerId: B, name: "Bob", stages: [3] },
      ]),
    ).toBe("Ann (donnes 2 et 4) et Bob (donne 3) ont perdu");
  });

  it("keeps the ids, so two « ? » stay apart", () => {
    const { names } = extremeWording(
      {
        points: 5,
        who: [
          { playerId: A, name: "?", stages: [1] },
          { playerId: B, name: "?", stages: [1] },
        ],
      },
      "donne",
      VERB,
    );

    expect(names.map(n => n.playerId)).toEqual([A, B]);
  });
});
