import { describe, expect, it } from "vitest";

import type {
  BoardgameId,
  GameId,
  GameStatsRecord,
  PlayerId,
} from "@/lib/domain";

import {
  bestDuos,
  bestTeamScores,
  DUOS_KEPT,
  statsContent,
  teamIndividualRecord,
  teamPlayerTallies,
  teamScoreRecord,
  teamStatsFor,
} from "./team-stats";

const SYMBIOSE = "symbiose" as BoardgameId;
const OTHER = "other" as BoardgameId;

const NAMES: Record<string, string> = {
  y: "Yannou",
  l: "Lucie",
  lu: "Lulu",
  r: "Rémi",
};
const [y, l, lu, r] = ["y", "l", "lu", "r"] as PlayerId[];

/** A party in teams: seats in order, each [player, team, score, won]. */
function party(
  id: string,
  endedAt: string,
  seats: Array<[PlayerId, number, number | null, boolean]>,
  boardgameId = SYMBIOSE,
): GameStatsRecord {
  return {
    gameId: id as GameId,
    boardgameId,
    boardgameName: boardgameId === SYMBIOSE ? "Symbiose" : "Autre",
    endedAt,
    mode: "teams",
    players: seats.map(([playerId, team, score, isWinner], seatOrder) => ({
      playerId,
      name: NAMES[playerId],
      seatOrder,
      team,
      score,
      isWinner,
    })),
  } as GameStatsRecord;
}

/** The party of 21/12: Yannou + Lulu 167 against Lucie + Rémi 131. */
const dec21 = party("dec21", "2026-12-21T20:00:00Z", [
  [y, 1, 105, true],
  [l, 2, 78, false],
  [lu, 1, 62, true],
  [r, 2, 53, false],
]);

/** Yannou + Lucie 150 against Lulu + Rémi 150: both teams win. */
const tied = party("tied", "2026-12-22T20:00:00Z", [
  [y, 1, 80, true],
  [lu, 2, 90, true],
  [l, 1, 70, true],
  [r, 2, 60, true],
]);

/** A later 167 by Lulu + Yannou again — level with the record, not above. */
const later167 = party("later", "2026-12-23T20:00:00Z", [
  [lu, 1, 67, true],
  [l, 2, 50, false],
  [y, 1, 100, true],
  [r, 2, 40, false],
]);

const records = [dec21, tied];

describe("teamScoreRecord", () => {
  it("is the best team total, its members by name", () => {
    expect(teamScoreRecord(records, SYMBIOSE)).toEqual({
      total: 167,
      members: ["Lulu", "Yannou"],
      memberIds: [lu, y],
      gameId: "dec21",
      endedAt: "2026-12-21T20:00:00Z",
    });
  });

  it("stays with the oldest party on a tie", () => {
    expect(teamScoreRecord([later167, ...records], SYMBIOSE)?.gameId).toBe(
      "dec21",
    );
  });

  it("is null with no party in teams on that game", () => {
    expect(teamScoreRecord([], SYMBIOSE)).toBeNull();
    expect(teamScoreRecord(records, OTHER)).toBeNull();
  });

  it("ignores a team none of whose members was scored", () => {
    const unscored = party("unscored", "2026-12-20T20:00:00Z", [
      [y, 1, null, true],
      [l, 2, null, false],
      [lu, 1, null, true],
      [r, 2, null, false],
    ]);
    expect(teamScoreRecord([unscored], SYMBIOSE)).toBeNull();
  });

  it("is the lowest team total on a game won by the lowest", () => {
    expect(teamScoreRecord(records, SYMBIOSE, "lowest")).toEqual({
      total: 131,
      members: ["Lucie", "Rémi"],
      memberIds: [l, r],
      gameId: "dec21",
      endedAt: "2026-12-21T20:00:00Z",
    });
  });

  it("keeps the oldest party on a tie for the lowest", () => {
    const later131 = party("later131", "2026-12-23T20:00:00Z", [
      [y, 1, 100, true],
      [l, 2, 31, false],
      [lu, 1, 100, true],
      [r, 2, 100, false],
    ]);

    expect(
      teamScoreRecord([later131, ...records], SYMBIOSE, "lowest")?.gameId,
    ).toBe("dec21");
  });
});

describe("teamIndividualRecord", () => {
  it("is the best single score of a party in teams, with the teammates", () => {
    expect(teamIndividualRecord(records, SYMBIOSE)).toEqual({
      score: 105,
      player: "Yannou",
      teammates: "Lulu",
      gameId: "dec21",
      endedAt: "2026-12-21T20:00:00Z",
    });
  });

  it("stays with the oldest party on a tie", () => {
    const again = party("again", "2026-12-23T20:00:00Z", [
      [r, 1, 105, true],
      [l, 2, 10, false],
      [lu, 1, 1, true],
      [y, 2, 2, false],
    ]);
    expect(teamIndividualRecord([again, ...records], SYMBIOSE)?.gameId).toBe(
      "dec21",
    );
  });

  it("is null with no party in teams on that game", () => {
    expect(teamIndividualRecord([], SYMBIOSE)).toBeNull();
    expect(teamIndividualRecord(records, OTHER)).toBeNull();
  });

  it("is the lowest single score on a game won by the lowest", () => {
    expect(teamIndividualRecord(records, SYMBIOSE, "lowest")).toEqual({
      score: 53,
      player: "Rémi",
      teammates: "Lucie",
      gameId: "dec21",
      endedAt: "2026-12-21T20:00:00Z",
    });
  });

  it("keeps the oldest party on a tie for the lowest", () => {
    const again = party("again", "2026-12-23T20:00:00Z", [
      [y, 1, 53, true],
      [l, 2, 100, false],
      [lu, 1, 100, true],
      [r, 2, 100, false],
    ]);

    expect(
      teamIndividualRecord([again, ...records], SYMBIOSE, "lowest")?.gameId,
    ).toBe("dec21");
  });
});

describe("teamPlayerTallies", () => {
  it("counts every party in teams, a tie as a win", () => {
    const tallies = teamPlayerTallies(records);
    expect(tallies.find(t => t.playerId === y)).toEqual({
      playerId: y,
      name: "Yannou",
      played: 2,
      won: 2,
    });
    expect(tallies.find(t => t.playerId === l)).toMatchObject({
      played: 2,
      won: 1,
    });
  });

  it("ranks by wins, then parties, then name", () => {
    expect(teamPlayerTallies(records).map(t => t.name)).toEqual([
      "Lulu",
      "Yannou",
      "Lucie",
      "Rémi",
    ]);
  });

  it("is empty with no party", () => {
    expect(teamPlayerTallies([])).toEqual([]);
  });
});

describe("bestDuos", () => {
  it("puts Lulu + Yannou first", () => {
    const duos = bestDuos([...records, later167]);
    expect(duos[0]).toEqual({
      members: [lu, y],
      names: ["Lulu", "Yannou"],
      played: 2,
      won: 2,
    });
  });

  it("only pairs teammates", () => {
    const duos = bestDuos([dec21]);
    expect(duos.map(d => d.names.join(" + "))).toEqual([
      "Lulu + Yannou",
      "Lucie + Rémi",
    ]);
  });

  it("pairs every two members of a larger team", () => {
    const three = party("three", "2026-12-20T20:00:00Z", [
      [y, 1, 1, true],
      [l, 1, 1, true],
      [lu, 1, 1, true],
      [r, 2, 1, false],
    ]);
    expect(bestDuos([three]).map(d => d.names.join(" + "))).toEqual([
      "Lucie + Lulu",
      "Lucie + Yannou",
      "Lulu + Yannou",
    ]);
  });

  it("ranks by wins, then win rate, then parties", () => {
    // Lulu + Yannou win dec21, then Lucie + Rémi beat them twice: 2 wins of
    // 3 against 1 of 3.
    const lr = (id: string, at: string) =>
      party(id, at, [
        [l, 1, 10, true],
        [y, 2, 1, false],
        [r, 1, 10, true],
        [lu, 2, 1, false],
      ]);
    const duos = bestDuos([
      dec21,
      lr("a", "2026-12-22T00:00:00Z"),
      lr("b", "2026-12-23T00:00:00Z"),
    ]);
    expect(duos.map(d => [d.names.join(" + "), d.won, d.played])).toEqual([
      ["Lucie + Rémi", 2, 3],
      ["Lulu + Yannou", 1, 3],
    ]);
  });

  it("counts a win only when both teammates are flagged winners", () => {
    const split = party("split", "2026-12-20T20:00:00Z", [
      [y, 1, 10, true],
      [l, 2, 5, false],
      [lu, 1, 10, false],
      [r, 2, 5, false],
    ]);
    expect(bestDuos([split]).find(d => d.names[1] === "Yannou")).toMatchObject({
      names: ["Lulu", "Yannou"],
      played: 1,
      won: 0,
    });
    // As each one's own tally reads it.
    expect(teamPlayerTallies([split]).find(t => t.playerId === lu)?.won).toBe(
      0,
    );
  });

  it("is empty with no party", () => {
    expect(bestDuos([])).toEqual([]);
  });
});

describe("bestTeamScores", () => {
  it("gives each game its best team score, by game name", () => {
    const other = party(
      "o",
      "2026-12-22T00:00:00Z",
      [
        [y, 1, 5, false],
        [l, 2, 9, true],
      ],
      OTHER,
    );
    expect(
      bestTeamScores([...records, other]).map(b => [
        b.boardgameName,
        b.record.total,
        b.record.members,
      ]),
    ).toEqual([
      ["Autre", 9, ["Lucie"]],
      ["Symbiose", 167, ["Lulu", "Yannou"]],
    ]);
  });

  it("leaves out a game none of whose teams was scored", () => {
    const unscored = party(
      "u",
      "2026-12-22T00:00:00Z",
      [
        [y, 1, null, true],
        [l, 2, null, false],
      ],
      OTHER,
    );

    expect(bestTeamScores([unscored])).toEqual([]);
  });

  it("ranks an undated party after the dated ones, so it loses a tie", () => {
    const undated = {
      ...party("n", "2026-12-20T00:00:00Z", [
        [lu, 1, 4, true],
        [r, 2, 1, false],
      ]),
      endedAt: null,
    };
    const dated = party("d", "2026-12-21T00:00:00Z", [
      [y, 1, 4, true],
      [l, 2, 1, false],
    ]);

    expect(teamScoreRecord([undated, dated], SYMBIOSE)?.members).toEqual([
      "Yannou",
    ]);
    expect(teamScoreRecord([dated, undated], SYMBIOSE)?.members).toEqual([
      "Yannou",
    ]);
  });

  it("keeps the lowest team total on a game won by the lowest score", () => {
    const lowest = (record: GameStatsRecord): GameStatsRecord => ({
      ...record,
      scoreDirection: "lowest",
    });
    const first = party(
      "o1",
      "2026-12-20T00:00:00Z",
      [
        [y, 1, 5, true],
        [l, 2, 9, false],
      ],
      OTHER,
    );
    const second = party(
      "o2",
      "2026-12-22T00:00:00Z",
      [
        [lu, 1, 12, false],
        [r, 2, 5, true],
      ],
      OTHER,
    );
    const best = bestTeamScores([lowest(first), lowest(second)]);

    expect(best.map(b => [b.record.total, b.record.members])).toEqual([
      [5, ["Yannou"]],
    ]);
  });
});

describe("teamStatsFor", () => {
  const all = [...records, later167];

  it("says why it is empty: no party on the games kept, or none of the players", () => {
    expect(teamStatsFor(all, []).empty).toBeNull();
    expect(teamStatsFor(all, [], [SYMBIOSE]).empty).toBe("games");
    expect(teamStatsFor(all, ["nobody" as PlayerId]).empty).toBe("players");
  });

  it("keeps everything when nobody is picked", () => {
    const view = teamStatsFor(all, []);
    expect(view.tallies).toHaveLength(4);
    expect(view.duos).toEqual(bestDuos(all).slice(0, DUOS_KEPT));
    expect(view.scores).toEqual(bestTeamScores(all));
  });

  it("narrows to the picked players and what counts one of them", () => {
    const view = teamStatsFor(all, [r]);
    expect(view.tallies.map(t => t.name)).toEqual(["Rémi"]);
    expect(view.duos.map(d => d.names.join(" + "))).toEqual([
      "Lulu + Rémi",
      "Lucie + Rémi",
    ]);
    // The record is Lulu + Yannou's: nothing of Rémi's to show.
    expect(view.scores).toEqual([]);
    expect(teamStatsFor(all, [r, y]).scores).toHaveLength(1);
  });

  it("ranks a podium of duos at most", () => {
    expect(bestDuos(all).length).toBeGreaterThan(DUOS_KEPT);
    expect(teamStatsFor(all, []).duos).toHaveLength(DUOS_KEPT);
  });

  it("leaves out the games unticked in « Jeux pris en compte »", () => {
    const elsewhere = party(
      "elsewhere",
      "2026-12-24T20:00:00Z",
      [
        [y, 1, 10, false],
        [r, 2, 30, true],
      ],
      OTHER,
    );
    const view = teamStatsFor([...all, elsewhere], [], [SYMBIOSE]);

    expect(view.tallies.map(t => [t.name, t.played, t.won])).toEqual([
      ["Rémi", 1, 1],
      ["Yannou", 1, 0],
    ]);
    expect(view.duos).toEqual([]);
    expect(view.scores.map(s => s.boardgameId)).toEqual([OTHER]);
  });

  it("keeps every game when none is unticked", () => {
    expect(teamStatsFor(all, [], [])).toEqual(teamStatsFor(all, []));
  });
});

describe("statsContent", () => {
  it("shows the team section alone when only teams have played", () => {
    expect(statsContent(0, 2)).toBe("teamsOnly");
  });

  it("is empty with no party at all, full with a classic one", () => {
    expect(statsContent(0, 0)).toBe("empty");
    expect(statsContent(3, 0)).toBe("full");
    expect(statsContent(3, 2)).toBe("full");
  });
});
