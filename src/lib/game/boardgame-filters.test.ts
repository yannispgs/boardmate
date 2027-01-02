import { describe, expect, it } from "vitest";

import type {
  Boardgame,
  BoardgameId,
  GameStatsRecord,
  PhaseSpec,
  PhaseTime,
  TeamFormat,
} from "@/lib/domain";
import {
  activeBoardgameFilterCount,
  type BoardgameEntry,
  type BoardgameFilter,
  boardgameEntries,
  filterBoardgames,
  historyKnown,
  NO_BOARDGAME_FILTER,
  playerCountChoices,
  sortBoardgames,
} from "./boardgame-filters";

function game(over: Partial<Boardgame> = {}): Boardgame {
  return {
    id: (over.name ?? "catan") as BoardgameId,
    name: "Catan",
    minPlayers: 3,
    maxPlayers: 4,
    kind: "competitive",
    avgDurationMin: null,
    phases: null,
    teamFormats: null,
    endCamps: null,
    ...over,
  } as Boardgame;
}

/** A finished party lasting `turnS` seconds, one turn each. */
function party(
  boardgame: string,
  turnS: number[],
  over: Partial<{ endedAt: string | null; phaseTimes: PhaseTime[] }> = {},
): GameStatsRecord {
  return {
    boardgameId: boardgame as BoardgameId,
    endedAt: "2026-03-10T20:00:00+00:00",
    turns: turnS.map(durationS => ({ round: 1, durationS, overtimeS: 0 })),
    ...over,
  } as unknown as GameStatsRecord;
}

function entry(
  over: Partial<Boardgame> = {},
  history: Partial<Omit<BoardgameEntry, "boardgame">> = {},
): BoardgameEntry {
  return {
    boardgame: game(over),
    durationMin: null,
    plays: 0,
    lastPlayedAt: null,
    ...history,
  };
}

function shownNames(
  entries: BoardgameEntry[],
  filter: Partial<BoardgameFilter>,
  query?: string,
): string[] {
  return filterBoardgames(
    entries,
    { ...NO_BOARDGAME_FILTER, ...filter },
    query,
  ).shown.map(e => e.boardgame.name);
}

const PHASES: PhaseSpec[] = [
  { key: "draft", label: "Draft" },
  { key: "projects", label: "Projets", clock: "turnTimer" },
] as PhaseSpec[];

describe("boardgameEntries", () => {
  function durationOf(
    records: GameStatsRecord[],
    over: Partial<Boardgame> = {},
  ): number | null {
    return boardgameEntries(
      [game({ id: "g" as BoardgameId, ...over })],
      records,
    )
      .map(e => e.durationMin)
      .at(0) as number | null;
  }

  it("takes the median of the group's timed parties over the sheet", () => {
    const records = [
      party("g", [600, 600]),
      party("g", [3600]),
      party("g", [1800]),
    ];

    expect(durationOf(records, { avgDurationMin: 90 })).toBe(30);
  });

  it("averages the two middle parties of an even count", () => {
    const records = [
      party("g", [600]),
      party("g", [1200]),
      party("g", [2400]),
      party("g", [6000]),
    ];

    expect(durationOf(records)).toBe(30);
  });

  it("counts the phases played outside the turns, not the turn phase's", () => {
    const records = [
      party("g", [600], {
        phaseTimes: [
          { stage: 1, phaseKey: "draft", durationS: 900 },
          { stage: 1, phaseKey: "projects", durationS: 700 },
        ] as PhaseTime[],
      }),
    ];

    expect(durationOf(records, { phases: PHASES })).toBe(25);
  });

  it("leaves out the parties that recorded no time", () => {
    const records = [party("g", []), party("g", [0]), party("g", [2400])];

    expect(durationOf(records, { avgDurationMin: 90 })).toBe(40);
  });

  it("falls back to the sheet, then to nothing", () => {
    expect(durationOf([party("g", [])], { avgDurationMin: 90 })).toBe(90);
    expect(durationOf([])).toBeNull();
  });

  it("leaves out a party opened only to write its scores down", () => {
    expect(durationOf([party("g", [59])], { avgDurationMin: 90 })).toBe(90);
    expect(durationOf([party("g", [60])], { avgDurationMin: 90 })).toBe(1);
  });

  it("counts each game's parties and finds the latest", () => {
    const records = [
      party("a", [], { endedAt: "2026-03-10T20:00:00+00:00" }),
      party("a", [], { endedAt: "2026-05-01T20:00:00+00:00" }),
      party("a", [], { endedAt: "2026-04-01T20:00:00+00:00" }),
      party("a", [], { endedAt: null }),
      party("other", []),
    ];

    const [a, b] = boardgameEntries(
      [game({ name: "a" }), game({ name: "b" })],
      records,
    );

    expect(a.plays).toBe(4);
    expect(a.lastPlayedAt).toBe("2026-05-01T20:00:00+00:00");
    expect(b.plays).toBe(0);
    expect(b.lastPlayedAt).toBeNull();
  });
});

describe("historyKnown", () => {
  const read = { allowed: true, loading: false, failed: false, parties: 0 };

  it("holds once read, a group with no party included", () => {
    expect(historyKnown(read)).toBe(true);
  });

  it("does not while loading, nor for an account that may not read it", () => {
    expect(historyKnown({ ...read, loading: true })).toBe(false);
    expect(historyKnown({ ...read, allowed: false })).toBe(false);
  });

  it("survives a failed refresh, not a failed first read", () => {
    expect(historyKnown({ ...read, failed: true })).toBe(false);
    expect(historyKnown({ ...read, failed: true, parties: 3 })).toBe(true);
  });
});

describe("filterBoardgames", () => {
  it("keeps everything when nothing is asked", () => {
    const entries = [entry({ name: "Catan" }), entry({ name: "Odin" })];

    expect(shownNames(entries, {})).toEqual(["Catan", "Odin"]);
  });

  it("searches the name without case or accents", () => {
    const entries = [entry({ name: "Forêt Mixte" }), entry({ name: "Odin" })];

    expect(shownNames(entries, {}, " foret ")).toEqual(["Forêt Mixte"]);
  });

  it("keeps the games playable at the table's size", () => {
    const entries = [
      entry({ name: "3-4" }),
      entry({ name: "2-5", minPlayers: 2, maxPlayers: 5 }),
      entry({ name: "6+", minPlayers: 6, maxPlayers: null }),
      entry({ name: "-5", minPlayers: null, maxPlayers: 5 }),
      entry({ name: "any", minPlayers: null, maxPlayers: null }),
    ];

    expect(shownNames(entries, { playerCount: 5 })).toEqual([
      "2-5",
      "-5",
      "any",
    ]);
    expect(shownNames(entries, { playerCount: 7 })).toEqual(["6+", "any"]);
  });

  it("cuts the durations at 30 and 60 minutes, both in the middle", () => {
    const entries = [29, 30, 60, 61].map(n =>
      entry({ name: String(n) }, { durationMin: n }),
    );

    expect(shownNames(entries, { duration: "short" })).toEqual(["29"]);
    expect(shownNames(entries, { duration: "medium" })).toEqual(["30", "60"]);
    expect(shownNames(entries, { duration: "long" })).toEqual(["61"]);
  });

  it("hides the games of unknown duration and counts them", () => {
    const entries = [
      entry({ name: "Known" }, { durationMin: 20 }),
      entry({ name: "Unknown" }),
      entry({ name: "Too big", minPlayers: 6, maxPlayers: 8 }),
    ];

    const result = filterBoardgames(entries, {
      ...NO_BOARDGAME_FILTER,
      playerCount: 4,
      duration: "short",
    });

    expect(result.shown.map(e => e.boardgame.name)).toEqual(["Known"]);
    // The game out for its table size is not one the duration hides.
    expect(result.unknownDuration).toBe(1);
  });

  it("counts no unknown duration without a duration filter", () => {
    const result = filterBoardgames([entry()], NO_BOARDGAME_FILTER);

    expect(result.unknownDuration).toBe(0);
  });

  const teams: TeamFormat[] = [{ players: 4, teams: 2, alternateSeats: true }];
  const teamsOnly: TeamFormat[] = [
    {
      players: 4,
      maxPlayers: 8,
      teams: 2,
      alternateSeats: false,
      uneven: true,
      teamsOnly: true,
    },
  ];
  const styled = [
    entry({ name: "Solo" }),
    entry({
      name: "Either",
      minPlayers: 2,
      maxPlayers: 5,
      teamFormats: teams,
    }),
    entry({
      name: "Teams",
      minPlayers: 4,
      maxPlayers: 8,
      teamFormats: teamsOnly,
    }),
    entry({ name: "Coop", kind: "cooperative" }),
    entry({ name: "Hybrid", kind: "hybrid" }),
    entry({ name: "Camps", endCamps: { camps: [], fates: [] } }),
    entry({ name: "Empty", teamFormats: [] }),
  ];

  it("answers each way of playing", () => {
    expect(shownNames(styled, { style: "solo" })).toEqual([
      "Solo",
      "Either",
      "Hybrid",
      "Empty",
    ]);
    expect(shownNames(styled, { style: "teams" })).toEqual([
      "Either",
      "Teams",
      "Camps",
    ]);
    expect(shownNames(styled, { style: "coop" })).toEqual(["Coop"]);
  });

  it("asks the format of the table's size once it is known", () => {
    // « Either » only has teams at four, though it seats five.
    expect(shownNames(styled, { style: "teams", playerCount: 5 })).toEqual([
      "Teams",
    ]);
    expect(shownNames(styled, { style: "teams", playerCount: 4 })).toEqual([
      "Either",
      "Teams",
      "Camps",
    ]);
    expect(shownNames(styled, { style: "solo", playerCount: 4 })).toEqual([
      "Solo",
      "Either",
      "Hybrid",
      "Empty",
    ]);
  });

  it("keeps a game out of « chacun pour soi » at a teams-only size", () => {
    // Teams only from four up, everyone for himself below.
    const mixed = [
      entry({
        name: "Mixed",
        minPlayers: 2,
        maxPlayers: 8,
        teamFormats: teamsOnly,
      }),
    ];

    expect(shownNames(mixed, { style: "solo" })).toEqual(["Mixed"]);
    expect(shownNames(mixed, { style: "solo", playerCount: 3 })).toEqual([
      "Mixed",
    ]);
    expect(shownNames(mixed, { style: "solo", playerCount: 4 })).toEqual([]);
  });
});

describe("sortBoardgames", () => {
  const entries = [
    entry({ name: "Never B" }),
    entry(
      { name: "Old" },
      { plays: 5, lastPlayedAt: "2026-01-01T20:00:00+00:00" },
    ),
    entry(
      { name: "Éclair" },
      { plays: 2, lastPlayedAt: "2026-06-01T20:00:00+00:00" },
    ),
    entry(
      { name: "Fresh" },
      { plays: 2, lastPlayedAt: "2026-06-01T20:00:00+00:00" },
    ),
    entry({ name: "Never A" }),
  ];
  const ordered = (sort: Parameters<typeof sortBoardgames>[1]) =>
    sortBoardgames(entries, sort).map(e => e.boardgame.name);

  it("orders by name as French reads it", () => {
    expect(ordered("name")).toEqual([
      "Éclair",
      "Fresh",
      "Never A",
      "Never B",
      "Old",
    ]);
  });

  it("puts the most played first, the never played last", () => {
    expect(ordered("mostPlayed")).toEqual([
      "Old",
      "Éclair",
      "Fresh",
      "Never A",
      "Never B",
    ]);
  });

  it("puts the latest played first, the never played last", () => {
    expect(ordered("recentlyPlayed")).toEqual([
      "Éclair",
      "Fresh",
      "Old",
      "Never A",
      "Never B",
    ]);
  });

  it("puts the never played first when asking for the longest unplayed", () => {
    expect(ordered("longestUnplayed")).toEqual([
      "Never A",
      "Never B",
      "Old",
      "Éclair",
      "Fresh",
    ]);
  });

  it("leaves the list it was given untouched", () => {
    sortBoardgames(entries, "name");

    expect(entries[0].boardgame.name).toBe("Never B");
  });
});

describe("activeBoardgameFilterCount", () => {
  it("counts the criteria that are on", () => {
    expect(activeBoardgameFilterCount(NO_BOARDGAME_FILTER)).toBe(0);
    expect(
      activeBoardgameFilterCount({
        playerCount: 5,
        duration: "short",
        style: "coop",
      }),
    ).toBe(3);
  });
});

describe("playerCountChoices", () => {
  it("offers only the sizes some game can be played at", () => {
    expect(
      playerCountChoices([
        game({ minPlayers: 2, maxPlayers: 3 }),
        game({ minPlayers: 5, maxPlayers: 6 }),
      ]),
    ).toEqual([2, 3, 5, 6]);
  });

  it("goes up to the highest bound known", () => {
    expect(
      playerCountChoices([game({ minPlayers: 3, maxPlayers: null })]),
    ).toEqual([3]);
  });

  it("offers nothing when no game gives a bound", () => {
    expect(playerCountChoices([])).toEqual([]);
    expect(
      playerCountChoices([game({ minPlayers: null, maxPlayers: null })]),
    ).toEqual([]);
  });
});
