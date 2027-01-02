import { describe, expect, it } from "vitest";

import type { Boardgame, BoardgameId, ScoringSpec } from "@/lib/domain";

import {
  type BoardgameFormState,
  boardgameInputOf,
  formStateOf,
  keptLogoOf,
  savedLines,
  submitError,
  tablesOf,
  withTeamPlay,
} from "./boardgame-form";

/** A game with nothing filled in beyond its name. */
const BARE: Boardgame = {
  id: "bg-1" as BoardgameId,
  name: "Odin",
  logoUrl: null,
  minPlayers: null,
  maxPlayers: null,
  recMinPlayers: null,
  recMaxPlayers: null,
  kind: "competitive",
  turnMode: "sequential",
  timed: true,
  chainable: false,
  avgDurationMin: null,
  tags: [],
  scoring: null,
  roundLimit: null,
  roundLimitByPlayers: {},
  dice: null,
  stages: null,
  phases: null,
  milestones: null,
  endCamps: null,
  roundGoals: [],
  trackSeatStats: false,
  turnCountVaries: false,
  boardGenerator: null,
  teamFormats: null,
  isActive: true,
  hasGames: false,
  createdAt: "2026-01-01T00:00:00.000Z",
};

/** A scored game on a category sheet, with every box the form has filled. */
const CATAN: Boardgame = {
  ...BARE,
  name: "Catan",
  logoUrl: "https://storage/catan.png",
  minPlayers: 3,
  maxPlayers: 4,
  recMinPlayers: 3,
  recMaxPlayers: 4,
  avgDurationMin: 90,
  tags: ["famille", "stratégie"],
  roundLimit: 12,
  roundLimitByPlayers: { 3: 14 },
  dice: { count: 2, sides: 6 },
  trackSeatStats: true,
  turnCountVaries: true,
  boardGenerator: "catan",
  teamFormats: [{ players: 4, teams: 2, alternateSeats: true }],
  scoring: {
    timing: "live",
    entry: "categories",
    stopCondition: { type: "scoreTarget", field: "vp", timing: "roundEnd" },
    winCondition: { type: "highest" },
    allowNegative: true,
    sheet: [{ key: "roads", label: "Routes" }],
    tieBreak: [
      { key: "t1", label: "Routes", source: "category", category: "roads" },
    ],
    startScore: 2,
  },
};

/** The blank form, with a name: what a creation starts from. */
const BLANK: BoardgameFormState = { ...formStateOf(null), name: "Jeu" };

/** A blank form, scored, with the given changes. */
function scored(changes: Partial<BoardgameFormState>): BoardgameFormState {
  return { ...BLANK, scored: true, ...changes };
}

describe("formStateOf", () => {
  it("starts a creation from blank fields", () => {
    const form = formStateOf(null);

    expect(form.name).toBe("");
    expect(form.turnMode).toBe("sequential");
    expect(form.timed).toBe(true);
    expect(form.scored).toBe(false);
    expect(form.sheet).toEqual([]);
    expect(form.tieBreak).toEqual([]);
  });

  it("reads every field of a game back as typed", () => {
    const form = formStateOf(CATAN);

    expect(form).toMatchObject({
      name: "Catan",
      minPlayers: "3",
      maxPlayers: "4",
      recMinPlayers: "3",
      recMaxPlayers: "4",
      avgDurationMin: "90",
      roundLimit: "12",
      roundLimitByPlayers: { 3: "14" },
      teamPlay: true,
      tags: "famille, stratégie",
      trackSeatStats: true,
      turnCountVaries: true,
      boardGenerator: "catan",
      diceTracked: true,
      diceCount: "2",
      diceSides: "6",
      scored: true,
      scoreTiming: "live",
      entry: "categories",
      winKind: "highest",
      stopsAtTarget: true,
      stopField: "vp",
      stopAtRoundEnd: true,
      allowNegative: true,
      sheet: CATAN.scoring?.sheet,
      tieBreak: CATAN.scoring?.tieBreak,
    });
    expect(form.teamFormats).toMatchObject([
      { players: "4", teams: "2", alternateSeats: true },
    ]);
  });

  it("leaves the boxes of an unfilled game empty", () => {
    expect(formStateOf(BARE)).toEqual({ ...formStateOf(null), name: "Odin" });
  });

  it("reads a scored game with no target nor sheet", () => {
    const form = formStateOf({
      ...BARE,
      scoring: {
        timing: "final",
        entry: "total",
        stopCondition: null,
        winCondition: { type: "lowest" },
        allowNegative: false,
      },
    });

    expect(form).toMatchObject({
      scored: true,
      winKind: "lowest",
      stopsAtTarget: false,
      stopField: "",
      stopAtRoundEnd: false,
      sheet: [],
      tieBreak: [],
    });
  });
});

describe("keptLogoOf", () => {
  it("shows the saved logo until it is being replaced", () => {
    expect(keptLogoOf(CATAN, false)).toBe("https://storage/catan.png");
    expect(keptLogoOf(CATAN, true)).toBeNull();
    expect(keptLogoOf(null, false)).toBeNull();
  });
});

describe("withTeamPlay", () => {
  it("opens a first format row when team play is ticked on an empty list", () => {
    const next = withTeamPlay([], true);

    expect(next.teamPlay).toBe(true);
    expect(next.teamFormats).toHaveLength(1);
  });

  it("keeps the formats already typed, ticked or not", () => {
    const formats = formStateOf(CATAN).teamFormats;

    expect(withTeamPlay(formats, true).teamFormats).toBe(formats);
    expect(withTeamPlay(formats, false)).toEqual({
      teamPlay: false,
      teamFormats: formats,
    });
  });
});

describe("tablesOf", () => {
  it("offers a tour count per table the box allows, plus the stored ones", () => {
    expect(
      tablesOf({
        ...BLANK,
        minPlayers: "2",
        maxPlayers: " 4 ",
        roundLimitByPlayers: { 6: "8" },
      }),
    ).toEqual([2, 3, 4, 6]);
  });

  it("offers none while the box is blank or not a number", () => {
    expect(tablesOf(BLANK)).toEqual([]);
    expect(tablesOf({ ...BLANK, minPlayers: "a", maxPlayers: "4" })).toEqual(
      [],
    );
  });
});

describe("boardgameInputOf", () => {
  it("builds a blank game with nothing but its trimmed name", () => {
    expect(boardgameInputOf({ ...BLANK, name: " Jeu " }, null, null)).toEqual({
      name: "Jeu",
      logoUrl: null,
      minPlayers: null,
      maxPlayers: null,
      roundLimit: null,
      roundLimitByPlayers: {},
      recMinPlayers: null,
      recMaxPlayers: null,
      avgDurationMin: null,
      teamFormats: null,
      tags: [],
      turnMode: "sequential",
      timed: true,
      chainable: false,
      kind: "competitive",
      trackSeatStats: false,
      turnCountVaries: false,
      boardGenerator: null,
      dice: null,
      scoring: null,
    });
  });

  it("gives an edited game back unchanged", () => {
    const {
      id: _id,
      stages: _stages,
      phases: _phases,
      milestones: _milestones,
      endCamps: _endCamps,
      roundGoals: _roundGoals,
      isActive: _isActive,
      hasGames: _hasGames,
      createdAt: _createdAt,
      ...edited
    } = CATAN;
    const input = boardgameInputOf(
      formStateOf(CATAN),
      CATAN.logoUrl,
      CATAN.scoring,
    );

    expect(input).toEqual({
      ...edited,
      scoring: {
        ...CATAN.scoring,
        tieBreak: [{ ...CATAN.scoring?.tieBreak?.[0], direction: "highest" }],
      },
    });
  });

  it("splits the tags and reads the numbers typed", () => {
    const input = boardgameInputOf(
      {
        ...BLANK,
        tags: " famille, ,stratégie ",
        minPlayers: "2",
        avgDurationMin: "abc",
        roundLimitByPlayers: { 2: "10", 3: "" },
      },
      "https://logo",
      null,
    );

    expect(input).toMatchObject({
      tags: ["famille", "stratégie"],
      minPlayers: 2,
      avgDurationMin: null,
      roundLimitByPlayers: { 2: 10 },
      logoUrl: "https://logo",
    });
  });

  it("saves no team format when team play is on but none is typed", () => {
    expect(
      boardgameInputOf({ ...BLANK, teamPlay: true }, null, null).teamFormats,
    ).toBeNull();
  });

  it("saves a game's team formats as they were, optional settings included", () => {
    const teamFormats = [
      {
        players: 4,
        maxPlayers: 12,
        teams: 2,
        alternateSeats: false,
        uneven: true,
        teamsOnly: true,
      },
    ];
    const form = formStateOf({ ...CATAN, teamFormats });

    expect(boardgameInputOf(form, null, null).teamFormats).toStrictEqual(
      teamFormats,
    );
    expect(
      boardgameInputOf(formStateOf(CATAN), null, null).teamFormats,
    ).toStrictEqual(CATAN.teamFormats);
  });

  it("drops the formats of a game no longer played in teams", () => {
    const form = { ...formStateOf(CATAN), teamPlay: false };

    expect(boardgameInputOf(form, null, null).teamFormats).toBeNull();
  });

  it("rolls two six-sided dice when the dice boxes are left blank", () => {
    expect(
      boardgameInputOf({ ...BLANK, diceTracked: true }, null, null).dice,
    ).toEqual({ count: 2, sides: 6 });
  });

  it("clears seat-order stats on a game everybody plays at once", () => {
    const form: BoardgameFormState = {
      ...BLANK,
      trackSeatStats: true,
      turnMode: "simultaneous",
    };

    expect(boardgameInputOf(form, null, null).trackSeatStats).toBe(false);
  });

  it("stops at the default target field, at once, when none is typed", () => {
    const scoring = boardgameInputOf(
      scored({ stopsAtTarget: true, stopField: "  " }),
      null,
      null,
    ).scoring;

    expect(scoring).toEqual({
      timing: "final",
      entry: "total",
      stopCondition: {
        type: "scoreTarget",
        field: "pointsToWin",
        timing: "immediate",
      },
      winCondition: { type: "highest" },
      allowNegative: false,
    });
  });

  it("keeps the scoring fields the form has no box for", () => {
    const previous: ScoringSpec = {
      timing: "final",
      entry: "total",
      stopCondition: null,
      winCondition: { type: "lowest" },
      allowNegative: false,
      totalSum: 250,
    };
    const scoring = boardgameInputOf(scored({}), null, previous).scoring;

    expect(scoring).toMatchObject({ totalSum: 250 });
    expect(scoring).not.toHaveProperty("sheet");
    expect(scoring).not.toHaveProperty("tieBreak");
  });

  it("saves the sheet cleaned of what editing left behind", () => {
    const form = scored({
      entry: "categories",
      sheet: [
        { key: "a", label: " Oiseaux ", teamNote: "  " },
        { key: "b", label: "  " },
        {
          label: " Biomes ",
          teamNote: " par équipe ",
          rankBonus: [3, 1],
          categories: [
            { key: "c", label: " Forêt ", teamNote: " x " },
            { key: "d", label: "" },
          ],
        },
        { label: "", categories: [{ key: "e", label: "Mer" }] },
        { label: "Vide", categories: [{ key: "f", label: " " }] },
      ],
      tieBreak: [
        { key: "t1", label: "Forêt", source: "category", category: "c" },
        { key: "t2", label: "Mer", source: "category", category: "e" },
      ],
    });
    const scoring = boardgameInputOf(form, null, null).scoring;

    expect(scoring?.sheet).toEqual([
      { key: "a", label: "Oiseaux" },
      {
        label: "Biomes",
        teamNote: "par équipe",
        rankBonus: [3, 1],
        categories: [{ key: "c", label: "Forêt", teamNote: "x" }],
      },
    ]);
    expect(scoring?.tieBreak).toEqual([
      {
        key: "t1",
        label: "Forêt",
        direction: "highest",
        source: "category",
        category: "c",
      },
    ]);
  });
});

describe("savedLines", () => {
  it("lists the named lines of a category sheet", () => {
    const form = scored({
      entry: "categories",
      sheet: [
        { key: "a", label: "Oiseaux" },
        { key: "b", label: "" },
      ],
    });

    expect(savedLines(form)).toEqual([{ key: "a", label: "Oiseaux" }]);
  });

  it("has no lines for a game not scored by categories", () => {
    expect(
      savedLines(scored({ sheet: [{ key: "a", label: "A" }] })),
    ).toBeUndefined();
  });
});

describe("submitError", () => {
  const lostRule = {
    key: "t1",
    label: "Routes",
    source: "category" as const,
    category: "roads",
  };

  it("lets a valid form through", () => {
    expect(submitError(BLANK)).toBeNull();
    expect(submitError(formStateOf(CATAN))).toBeNull();
  });

  it("refuses team formats that cannot be saved", () => {
    const form = {
      ...BLANK,
      teamPlay: true,
      teamFormats: withTeamPlay([], true).teamFormats,
    };

    expect(submitError(form)).toBe(
      "Les équipes doivent être de même taille (au moins 2).",
    );
  });

  it("refuses a tie-break rule on a line the sheet does not have", () => {
    expect(submitError(scored({ tieBreak: [lostRule] }))).toMatch(
      /n'est plus compté par catégories/,
    );
    expect(
      submitError(
        scored({
          entry: "categories",
          sheet: [{ key: "cities", label: "Villes" }],
          tieBreak: [lostRule],
        }),
      ),
    ).toMatch(/n'a pas de ligne de la feuille/);
  });

  it("ignores the rules of a game that is not scored", () => {
    expect(submitError({ ...BLANK, tieBreak: [lostRule] })).toBeNull();
  });
});
