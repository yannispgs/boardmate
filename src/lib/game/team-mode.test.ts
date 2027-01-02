import { describe, expect, it } from "vitest";

import type { PlayerId, TeamFormat } from "@/lib/domain";

import { rotateToFirst } from "./first-player-wheel";
import {
  alternateSeats,
  dealtTeams,
  formatFor,
  isAlternating,
  listedTeams,
  nextTeam,
  placedTeams,
  playsOnlyInTeams,
  rankTeams,
  refilledTeams,
  seatForTeams,
  seatingAllowed,
  seatOrderRefusal,
  seatsByTeam,
  seatsTurnAbout,
  sharedPlayerCount,
  shuffledTeams,
  splitByMode,
  teamLabel,
  teamSizeRule,
  teamsAreValid,
  teamTotals,
  teamWinners,
  wholeTeams,
  withTeamNote,
} from "./team-mode";

const id = (name: string) => name as PlayerId;
const [y, l, lu, r] = [id("y"), id("l"), id("lu"), id("r")];
const symbiose: TeamFormat[] = [{ players: 4, teams: 2, alternateSeats: true }];
/** Code Names: two teams of any size, and nothing else. */
const codeNames: TeamFormat = {
  players: 4,
  maxPlayers: 12,
  teams: 2,
  alternateSeats: false,
  uneven: true,
  teamsOnly: true,
};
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

  it("holds over a whole range of player counts, both ends in", () => {
    const counts = [3, 4, 5, 12, 13];

    expect(counts.map(n => formatFor([codeNames], n) !== null)).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it("skips the counts of a range that equal teams can't split", () => {
    const even = { ...symbiose[0], maxPlayers: 8 };

    expect([4, 5, 6, 7, 8].map(n => formatFor([even], n))).toEqual([
      even,
      null,
      even,
      null,
      even,
    ]);
  });
});

describe("playsOnlyInTeams", () => {
  const box = { minPlayers: 4, maxPlayers: 12, teamFormats: [codeNames] };

  it("holds when every table of the box is only played in teams", () => {
    expect(playsOnlyInTeams(box)).toBe(true);
  });

  it("is off as soon as one table may be played otherwise", () => {
    expect(playsOnlyInTeams({ ...box, minPlayers: 3 })).toBe(false);
    expect(playsOnlyInTeams({ ...box, teamFormats: symbiose })).toBe(false);
    expect(playsOnlyInTeams({ ...box, teamFormats: null })).toBe(false);
  });

  it("is off for a box whose player counts are unknown or upside down", () => {
    expect(playsOnlyInTeams({ ...box, minPlayers: null })).toBe(false);
    expect(playsOnlyInTeams({ ...box, maxPlayers: null })).toBe(false);
    expect(playsOnlyInTeams({ ...box, maxPlayers: 3 })).toBe(false);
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

  it("takes uneven teams of two players at the least", () => {
    expect(teamsAreValid(codeNames, [1, 1, 2, 2, 2])).toBe(true);
    expect(teamsAreValid(codeNames, [1, 2, 2, 2, 2])).toBe(false);
    expect(teamsAreValid(codeNames, [2, 2, 2, 2])).toBe(false);
    expect(teamsAreValid(codeNames, [1, 1, 2, 2, 3])).toBe(false);
    expect(teamsAreValid(codeNames, [1, 1, 2])).toBe(false);
  });
});

describe("teamSizeRule", () => {
  it("says what the teams of the format have to be", () => {
    expect(teamSizeRule(codeNames)).toBe("Au moins 2 joueurs par équipe.");
    expect(teamSizeRule(symbiose[0])).toBe(
      "Les équipes doivent être de même taille.",
    );
  });
});

describe("seatsTurnAbout", () => {
  it("never seats uneven teams turn about, whatever the format says", () => {
    expect(seatsTurnAbout(symbiose[0])).toBe(true);
    expect(seatsTurnAbout({ ...symbiose[0], uneven: true })).toBe(false);
    expect(seatsTurnAbout(codeNames)).toBe(false);
  });
});

describe("refilledTeams", () => {
  it("seats a newcomer with the smallest team", () => {
    expect(refilledTeams([1, 2, 1, 2, 1, null], { teams: 2 })).toEqual([
      1, 2, 1, 2, 1, 2,
    ]);
    expect(refilledTeams([null, null, 1, null], { teams: 2 })).toEqual([
      2, 1, 1, 2,
    ]);
  });

  it("moves the last seated of a team left too large", () => {
    expect(refilledTeams([1, 1, 1, 2], { teams: 2 })).toEqual([1, 1, 2, 2]);
    expect(refilledTeams([1, 1, 1, 1, 1], { teams: 2 })).toEqual([
      1, 1, 1, 2, 2,
    ]);
  });

  it("keeps teams one player apart as they are", () => {
    expect(refilledTeams([2, 2, 1, 2, 1], { teams: 2 })).toEqual([
      2, 2, 1, 2, 1,
    ]);
  });

  it("moves nobody between uneven teams that hold as they are", () => {
    expect(refilledTeams([1, 1, 1, 1, 1, 2, 2, null], codeNames)).toEqual([
      1, 1, 1, 1, 1, 2, 2, 2,
    ]);
    expect(refilledTeams([1, 1, 1, 1, 2], codeNames)).toEqual([1, 1, 1, 2, 2]);
  });

  it("deals again a seat on a team the format does not have", () => {
    expect(refilledTeams([1, 2, 3, 2], { teams: 2 })).toEqual([1, 2, 1, 2]);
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

describe("isAlternating", () => {
  it("stays alternating under any rotation", () => {
    for (let first = 0; first < 4; first++) {
      expect(isAlternating(rotateToFirst([1, 2, 1, 2], first))).toBe(true);
    }
  });
  it("detects neighbours of the same team", () => {
    expect(isAlternating([1, 1, 2, 2])).toBe(false);
  });

  it("reads a table of fewer than two seats as alternating", () => {
    expect(isAlternating([])).toBe(true);
    expect(isAlternating([1])).toBe(true);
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

  it("names the members alphabetically, French order, whatever their seats", () => {
    expect(teamLabel(["Yannou", "Lulu"])).toBe("Lulu + Yannou");
    expect(teamLabel(["Rémi", "Elise", "Éric"])).toBe("Elise + Éric + Rémi");
  });

  it("leaves the names it is given in their order", () => {
    const names = ["Yannou", "Lulu"];
    teamLabel(names);

    expect(names).toEqual(["Yannou", "Lulu"]);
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

describe("listedTeams", () => {
  it("names each team by its members, with its total and whether it won", () => {
    expect(
      listedTeams([
        { name: "Yannou", team: 1, score: 105, isWinner: true },
        { name: "Arthur", team: 2, score: 78, isWinner: false },
        { name: "Lulu", team: 1, score: 62, isWinner: true },
        { name: "Bea", team: 2, score: null, isWinner: false },
      ]),
    ).toEqual([
      { team: 1, label: "Lulu + Yannou", total: 167, won: true },
      { team: 2, label: "Arthur + Bea", total: 78, won: false },
    ]);
  });

  it("gives no total to a team nobody scored, and ignores seats with no team", () => {
    expect(
      listedTeams([
        { name: "A", team: 2, score: null, isWinner: false },
        { name: "B", team: null, score: 3, isWinner: true },
        { name: "C", team: 1, score: null, isWinner: false },
      ]),
    ).toEqual([
      { team: 1, label: "C", total: null, won: false },
      { team: 2, label: "A", total: null, won: false },
    ]);
  });
});

describe("dealtTeams", () => {
  it("deals the teams round the table", () => {
    expect(dealtTeams(4, 2)).toEqual([1, 2, 1, 2]);
    expect(dealtTeams(6, 3)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(dealtTeams(5, 2)).toEqual([1, 2, 1, 2, 1]);
  });
});

describe("nextTeam", () => {
  it("moves on to the next team, round to the first", () => {
    expect(nextTeam(1, 2)).toBe(2);
    expect(nextTeam(2, 2)).toBe(1);
    expect(nextTeam(2, 3)).toBe(3);
  });
});

describe("shuffledTeams", () => {
  it("always draws teams of equal size", () => {
    const format = { players: 6, teams: 3, alternateSeats: false };
    for (let k = 0; k < 20; k++) {
      expect(teamsAreValid(format, shuffledTeams(6, 3))).toBe(true);
    }
  });

  it("draws teams one player apart at an odd table", () => {
    for (let k = 0; k < 20; k++) {
      const first = shuffledTeams(5, 2).filter(t => t === 1);

      expect(first).toHaveLength(3);
    }
  });

  it("follows the random source", () => {
    expect(shuffledTeams(4, 2, () => 0)).toEqual([2, 1, 2, 1]);
  });
});

describe("seatForTeams", () => {
  const format = symbiose[0];

  it("reseats teammates sitting side by side", () => {
    expect(seatForTeams(format, [y, l, lu, r], [1, 1, 2, 2])).toEqual({
      playerIds: [y, lu, l, r],
      teams: [1, 2, 1, 2],
    });
  });

  it("keeps an order that already alternates, first player included", () => {
    expect(seatForTeams(format, [l, lu, r, y], [2, 1, 2, 1])).toEqual({
      playerIds: [l, lu, r, y],
      teams: [2, 1, 2, 1],
    });
  });

  it("leaves unequal teams and free seating alone", () => {
    expect(seatForTeams(format, [y, l, lu, r], [1, 1, 1, 2]).playerIds).toEqual(
      [y, l, lu, r],
    );
    const free = { ...format, alternateSeats: false };
    expect(seatForTeams(free, [y, l, lu, r], [1, 1, 2, 2]).playerIds).toEqual([
      y,
      l,
      lu,
      r,
    ]);
  });
});

describe("seatingAllowed", () => {
  const format = symbiose[0];

  it("refuses teammates side by side once the teams are complete", () => {
    expect(seatingAllowed(format, [1, 1, 2, 2])).toBe(false);
    expect(seatingAllowed(format, [2, 1, 2, 1])).toBe(true);
    expect(seatingAllowed(format, [1, 1, 1, 2])).toBe(true);
    expect(
      seatingAllowed({ ...format, alternateSeats: false }, [1, 1, 2, 2]),
    ).toBe(true);
  });
});

describe("rankTeams", () => {
  it("orders teams best first, level teams sharing a rank", () => {
    const totals = [
      { team: 1, members: [id("a")], total: 10 },
      { team: 2, members: [id("b")], total: 30 },
      { team: 3, members: [id("c")], total: 10 },
    ];

    expect(rankTeams(totals, "highest").map(t => [t.team, t.rank])).toEqual([
      [2, 1],
      [1, 2],
      [3, 2],
    ]);
    expect(rankTeams(totals, "lowest").map(t => [t.team, t.rank])).toEqual([
      [1, 1],
      [3, 1],
      [2, 3],
    ]);
  });
});

describe("placedTeams", () => {
  const ranked = [
    { team: 2, members: [id("b")], total: 30, rank: 1 },
    { team: 1, members: [id("a")], total: 20, rank: 2 },
    { team: 3, members: [id("c")], total: 10, rank: 3 },
  ];

  it("puts the crowned team first, whatever the points said", () => {
    expect(placedTeams(ranked, [id("a")])?.map(t => [t.team, t.rank])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });

  it("keeps the ranked order when the points crowned the winners", () => {
    expect(placedTeams(ranked, [id("b")])).toEqual(ranked);
    expect(placedTeams(undefined, [])).toBeUndefined();
  });
});

describe("wholeTeams", () => {
  const seats = [
    { playerId: y, team: 1 },
    { playerId: l, team: 2 },
    { playerId: lu, team: 1 },
    { playerId: r, team: 2 },
  ];

  it("crowns every member of a team one of them was picked from", () => {
    expect(wholeTeams([lu], seats)).toEqual([y, lu]);
  });

  it("picking from every team is a shared win, nobody twice", () => {
    expect(wholeTeams([y, lu, r], seats)).toEqual([y, l, lu, r]);
    expect(wholeTeams([], seats)).toEqual([]);
  });
});

describe("sharedPlayerCount", () => {
  it("names the first player count given to two formats", () => {
    expect(
      sharedPlayerCount([
        [4, 4],
        [6, 6],
        [8, 8],
        [6, 6],
        [4, 4],
      ]),
    ).toBe(4);
  });

  it("names where two ranges meet, whichever comes first", () => {
    expect(
      sharedPlayerCount([
        [4, 8],
        [6, 12],
      ]),
    ).toBe(6);
    expect(
      sharedPlayerCount([
        [6, 12],
        [4, 6],
      ]),
    ).toBe(6);
    expect(
      sharedPlayerCount([
        [4, 12],
        [6, 6],
      ]),
    ).toBe(6);
  });

  it("is null when every format stands apart", () => {
    expect(
      sharedPlayerCount([
        [4, 5],
        [6, 8],
      ]),
    ).toBeNull();
    expect(sharedPlayerCount([])).toBeNull();
  });
});

describe("seatsByTeam", () => {
  it("groups seats by team number, each in seat order, teamless seats out", () => {
    const seats = [
      { id: "a", team: 2 },
      { id: "b", team: null },
      { id: "c", team: 1 },
      { id: "d", team: 2 },
      { id: "e", team: 1 },
    ];

    expect(seatsByTeam(seats)).toEqual([
      { team: 1, members: [seats[2], seats[4]] },
      { team: 2, members: [seats[0], seats[3]] },
    ]);
  });

  it("is empty with no seat on a team", () => {
    expect(seatsByTeam([{ team: null }])).toEqual([]);
  });
});

describe("seatOrderRefusal", () => {
  it("refuses an order that seats teammates side by side when the format alternates", () => {
    expect(seatOrderRefusal([2, 1, 1, 2], true)).toBe(
      "Les coéquipiers doivent rester en alternance autour de la table.",
    );
  });

  it("takes any alternating order, a rotation included", () => {
    expect(seatOrderRefusal([1, 2, 1, 2], true)).toBeNull();
    expect(seatOrderRefusal(rotateToFirst([1, 2, 1, 2], 1), true)).toBeNull();
  });

  it("takes any order when the format does not alternate, or in a classic party", () => {
    expect(seatOrderRefusal([1, 1, 2, 2], false)).toBeNull();
    expect(seatOrderRefusal([null, null, null], true)).toBeNull();
  });
});

describe("withTeamNote", () => {
  const field: { label: string; teamNote?: string } = { label: "Soleil" };

  it("sets the note as typed, spaces included", () => {
    expect(withTeamNote(field, "Plateau ")).toEqual({
      label: "Soleil",
      teamNote: "Plateau ",
    });
  });

  it("leaves the key out for an empty note", () => {
    expect(withTeamNote({ ...field, teamNote: "Plateau" }, "")).toEqual({
      label: "Soleil",
    });
  });
});
