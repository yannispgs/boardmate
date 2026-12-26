import { describe, expect, it } from "vitest";

import type {
  Boardgame,
  PlayerId,
  ScoringSpec,
  StageScore,
  TieBreakRecord,
} from "@/lib/domain";
import { totalOutcome } from "./end-outcome";
import {
  changedStages,
  correctedTeamRanking,
  correctedTeamWinners,
  correctedWinners,
  correctionSeed,
  correctsByStage,
  keptTieBreak,
  recordedStages,
  resettledTieBreak,
  scoresCorrectable,
  stageDerivedKeys,
  stageTotals,
  withStageEntry,
} from "./score-correction";

const id = (value: string) => value as PlayerId;

const TOTAL = {
  timing: "final",
  entry: "total",
  winCondition: { type: "highest" },
} as ScoringSpec;
const PAIRS = { ...TOTAL, entry: "pairs" } as ScoringSpec;
const CATEGORIES = {
  ...TOTAL,
  entry: "categories",
  sheet: [
    { key: "arbres", label: "Arbres" },
    { key: "animaux", label: "Animaux" },
  ],
} as ScoringSpec;

function game(
  scoring: ScoringSpec | null,
  advance?: string,
): Pick<Boardgame, "scoring" | "stages"> {
  return {
    scoring,
    stages: advance === undefined ? null : { label: "Manche", advance },
  } as Pick<Boardgame, "scoring" | "stages">;
}

describe("scoresCorrectable", () => {
  it("corrects every scored game, manches included", () => {
    expect(scoresCorrectable(game(TOTAL))).toBe(true);
    expect(scoresCorrectable(game(PAIRS))).toBe(true);
    expect(scoresCorrectable(game(CATEGORIES, "schedule"))).toBe(true);
    expect(scoresCorrectable(game(TOTAL, "manual"))).toBe(true);
  });

  it("leaves out a game with no score", () => {
    expect(scoresCorrectable(game(null))).toBe(false);
  });
});

const ODIN_SCORES: StageScore[] = [
  { stage: 1, playerId: id("a"), points: 0 },
  { stage: 1, playerId: id("b"), points: 4 },
  { stage: 2, playerId: id("a"), points: 6 },
  { stage: 2, playerId: id("b"), points: 0 },
];

describe("correctsByStage", () => {
  it("reads a manche-by-manche game off its recorded manches", () => {
    expect(correctsByStage(game(TOTAL, "manual"), ODIN_SCORES)).toBe(true);
  });

  it("types the totals of one added without its manches, or of any other game", () => {
    expect(correctsByStage(game(TOTAL, "manual"), [])).toBe(false);
    expect(correctsByStage(game(TOTAL, "schedule"), ODIN_SCORES)).toBe(false);
    expect(correctsByStage(game(TOTAL), ODIN_SCORES)).toBe(false);
  });
});

describe("stageDerivedKeys", () => {
  const wingspan = {
    ...CATEGORIES,
    sheet: [
      { key: "oiseaux", label: "Oiseaux" },
      { key: "manches", label: "Objectifs de manche", derived: "stageGoals" },
    ],
  } as ScoringSpec;

  it("locks the line summed from recorded manches", () => {
    expect(stageDerivedKeys(wingspan, ODIN_SCORES)).toEqual(["manches"]);
  });

  it("leaves it typed when no manche was recorded, and has none elsewhere", () => {
    expect(stageDerivedKeys(wingspan, [])).toEqual([]);
    expect(stageDerivedKeys(CATEGORIES, ODIN_SCORES)).toEqual([]);
    expect(stageDerivedKeys(TOTAL, ODIN_SCORES)).toEqual([]);
  });
});

describe("recordedStages", () => {
  it("lists every manche, oldest first", () => {
    expect(recordedStages([...ODIN_SCORES].reverse())).toEqual([
      { stage: 1, points: { a: 0, b: 4 } },
      { stage: 2, points: { a: 6, b: 0 } },
    ]);
  });
});

describe("withStageEntry and changedStages", () => {
  it("replaces one manche and says only that one changed", () => {
    const after = withStageEntry(ODIN_SCORES, 2, [
      { playerId: id("a"), points: 3 },
      { playerId: id("b"), points: 0 },
    ]);

    expect(recordedStages(after)).toEqual([
      { stage: 1, points: { a: 0, b: 4 } },
      { stage: 2, points: { a: 3, b: 0 } },
    ]);
    expect(changedStages(ODIN_SCORES, after)).toEqual([2]);
  });

  it("lists several changed manches in order", () => {
    const after = withStageEntry(
      withStageEntry(ODIN_SCORES, 2, [
        { playerId: id("a"), points: 3 },
        { playerId: id("b"), points: 0 },
      ]),
      1,
      [
        { playerId: id("a"), points: 0 },
        { playerId: id("b"), points: 5 },
      ],
    );

    expect(changedStages(ODIN_SCORES, after)).toEqual([1, 2]);
  });

  it("keeps the phases ticked, and writes a manche whose tick alone changed", () => {
    const ticked = withStageEntry(ODIN_SCORES, 1, [
      { playerId: id("a"), points: 0, cleared: true },
      { playerId: id("b"), points: 4, cleared: false },
    ]);

    expect(ticked.filter(s => s.stage === 1)).toEqual([
      { stage: 1, playerId: id("a"), points: 0, cleared: true },
      { stage: 1, playerId: id("b"), points: 4, cleared: false },
    ]);
    expect(changedStages(ODIN_SCORES, ticked)).toEqual([1]);
  });

  it("keeps the safety token, and writes a donne whose token alone changed", () => {
    const hedged = withStageEntry(ODIN_SCORES, 1, [
      { playerId: id("a"), points: 0, hedged: true },
      { playerId: id("b"), points: 4 },
    ]);

    expect(hedged.filter(s => s.stage === 1)).toEqual([
      { stage: 1, playerId: id("a"), points: 0, hedged: true },
      { stage: 1, playerId: id("b"), points: 4 },
    ]);
    expect(changedStages(ODIN_SCORES, hedged)).toEqual([1]);
  });

  it("finds nothing to write when the manche is entered again unchanged", () => {
    const after = withStageEntry(ODIN_SCORES, 1, [
      { playerId: id("a"), points: 0 },
      { playerId: id("b"), points: 4 },
    ]);

    expect(changedStages(ODIN_SCORES, after)).toEqual([]);
  });
});

describe("stageTotals", () => {
  it("sums each player's manches, zero for one with none", () => {
    expect(stageTotals([id("a"), id("b"), id("c")], ODIN_SCORES)).toEqual({
      a: "6",
      b: "4",
      c: "0",
    });
  });
});

describe("correctionSeed", () => {
  it("types the totals back in", () => {
    const seed = correctionSeed(TOTAL, [
      { playerId: id("a"), score: 12, scoreBreakdown: null },
      { playerId: id("b"), score: null, scoreBreakdown: null },
    ]);

    expect(seed).toEqual({
      entryMode: "total",
      totals: { a: "12", b: "" },
      catRaw: {},
      piles: {},
    });
  });

  it("reopens the ring of piles when every seat kept its pair", () => {
    const seed = correctionSeed(PAIRS, [
      { playerId: id("a"), score: 6, scoreBreakdown: { left: 3, right: 2 } },
      { playerId: id("b"), score: 10, scoreBreakdown: { left: 2, right: 5 } },
      { playerId: id("c"), score: 15, scoreBreakdown: { left: 5, right: 3 } },
    ]);

    expect(seed.entryMode).toBe("detail");
    expect(seed.piles).toEqual({ pile0: 2, pile1: 5, pile2: 3 });
  });

  it("reopens the category grid when every player kept it", () => {
    const seed = correctionSeed(CATEGORIES, [
      {
        playerId: id("a"),
        score: 9,
        scoreBreakdown: { arbres: 4, animaux: 5 },
      },
    ]);

    expect(seed.entryMode).toBe("detail");
    expect(seed.catRaw).toEqual({ a: { arbres: "4", animaux: "5" } });
  });

  it("falls back to the totals when a player's detail is missing", () => {
    const seats = [
      { playerId: id("a"), score: 9, scoreBreakdown: { arbres: 9 } },
      { playerId: id("b"), score: 7, scoreBreakdown: null },
    ];

    expect(correctionSeed(CATEGORIES, seats).entryMode).toBe("total");
    expect(correctionSeed(PAIRS, seats).entryMode).toBe("total");
  });
});

describe("keptTieBreak", () => {
  const record: TieBreakRecord = {
    tied: [id("a"), id("b")],
    steps: [],
    shared: false,
  };
  const before = { a: 10, b: 10, c: 4 };

  it("keeps the record while the level leaders and the crown are untouched", () => {
    expect(
      keptTieBreak(
        record,
        TOTAL,
        before,
        { a: 10, b: 10, c: 7 },
        [id("a")],
        [id("a")],
      ),
    ).toBe(record);
  });

  it("drops it once a level leader's score moves", () => {
    expect(
      keptTieBreak(
        record,
        TOTAL,
        before,
        { a: 11, b: 10, c: 4 },
        [id("a")],
        [id("a")],
      ),
    ).toBeNull();
  });

  it("drops it once somebody else joins the lead", () => {
    expect(
      keptTieBreak(
        record,
        TOTAL,
        before,
        { a: 10, b: 10, c: 10 },
        [id("a")],
        [id("a")],
      ),
    ).toBeNull();
  });

  it("drops it once the crown changes hands", () => {
    expect(
      keptTieBreak(record, TOTAL, before, before, [id("a")], [id("b")]),
    ).toBeNull();
  });

  it("reads the lead at the low end on a game won low", () => {
    const low = { ...TOTAL, winCondition: { type: "lowest" } } as ScoringSpec;
    const lowBefore = { a: 2, b: 2, c: 9 };

    expect(
      keptTieBreak(record, low, lowBefore, lowBefore, [id("a")], [id("a")]),
    ).toBe(record);
  });

  it("has nothing to keep when nothing was settled", () => {
    expect(keptTieBreak(null, TOTAL, before, before, [], [])).toBeNull();
  });
});

describe("resettledTieBreak", () => {
  const DARWIN = {
    ...TOTAL,
    entry: "categories",
    tieBreak: [
      {
        key: "theories",
        label: "Le plus de PV en Théories",
        source: "category",
        category: "theories",
      },
    ],
  } as ScoringSpec;
  // A and B level on 20, B crowned on « B 12 » in Théories.
  const record: TieBreakRecord = {
    tied: [id("a"), id("b")],
    steps: [
      {
        key: "theories",
        label: "Le plus de PV en Théories",
        values: { a: 10, b: 12 },
        survivors: [id("b")],
      },
    ],
    shared: false,
  };
  const after = { a: 20, b: 20, c: 7 };

  it("crowns again on the corrected line when the totals stay level", () => {
    // B's Théories and Découvertes swapped: still 20, but 8 in Théories now.
    const settled = resettledTieBreak(record, DARWIN, after, {
      breakdowns: {
        a: { decouvertes: 10, theories: 10 },
        b: { decouvertes: 12, theories: 8 },
        c: { decouvertes: 7, theories: 0 },
      },
    });

    expect(settled?.winners).toEqual([id("a")]);
    expect(settled?.record).toEqual({
      tied: [id("a"), id("b")],
      steps: [
        {
          key: "theories",
          label: "Le plus de PV en Théories",
          values: { a: 10, b: 8 },
          survivors: [id("a")],
        },
      ],
      shared: false,
    });
  });

  it("reads the last manche again too (Luz)", () => {
    const luz = {
      ...TOTAL,
      tieBreak: [{ key: "last", label: "Dernière donne", source: "lastStage" }],
    } as ScoringSpec;
    const settled = resettledTieBreak(
      { ...record, steps: [{ ...record.steps[0], key: "last" }] },
      luz,
      after,
      { lastStage: { a: 6, b: 2, c: 1 } },
    );

    expect(settled?.winners).toEqual([id("a")]);
  });

  it("reads back what the table entered, without asking it twice", () => {
    const withAsk = {
      ...DARWIN,
      tieBreak: [
        { key: "jetons", label: "Le plus de jetons", source: "ask" },
        ...(DARWIN.tieBreak ?? []),
      ],
    } as ScoringSpec;
    const asked: TieBreakRecord = {
      ...record,
      steps: [
        {
          key: "jetons",
          label: "Le plus de jetons",
          values: { a: 3, b: 3 },
          survivors: [id("a"), id("b")],
        },
        ...record.steps,
      ],
    };
    const settled = resettledTieBreak(asked, withAsk, after, {
      breakdowns: { a: { theories: 10 }, b: { theories: 8 } },
    });

    expect(settled?.winners).toEqual([id("a")]);
    expect(settled?.record.steps.map(s => s.key)).toEqual([
      "jetons",
      "theories",
    ]);
  });

  describe("behind a turn rule (Catan's, then the sheet)", () => {
    const turnFirst = {
      ...DARWIN,
      tieBreak: [
        {
          key: "tour",
          label: "Celui dont c'est le tour",
          source: "currentTurn",
        },
        ...(DARWIN.tieBreak ?? []),
      ],
    } as ScoringSpec;
    const sheet = { breakdowns: { a: { theories: 3 }, b: { theories: 7 } } };

    it("keeps the turn holder the record kept, ahead of the sheet", () => {
      // A held the turn and won on it; an unrelated cell is corrected.
      const held: TieBreakRecord = {
        tied: [id("a"), id("b")],
        steps: [
          {
            key: "tour",
            label: "Celui dont c'est le tour",
            values: { a: 1, b: 0 },
            survivors: [id("a")],
          },
        ],
        shared: false,
      };
      const settled = resettledTieBreak(held, turnFirst, after, sheet);

      expect(settled?.winners).toEqual([id("a")]);
      expect(settled?.record.steps).toEqual(held.steps);
    });

    it("replays a turn held by none of the tied players", () => {
      const nobody: TieBreakRecord = {
        tied: [id("a"), id("b")],
        steps: [
          {
            key: "tour",
            label: "Celui dont c'est le tour",
            values: { a: 0, b: 0 },
            survivors: [id("a"), id("b")],
          },
          { ...record.steps[0], values: { a: 10, b: 12 } },
        ],
        shared: false,
      };

      expect(
        resettledTieBreak(nobody, turnFirst, after, sheet)?.winners,
      ).toEqual([id("b")]);
    });

    it("leaves it to the table when the record never ran the turn rule", () => {
      // Saved before the turn rule existed: who held the turn is not known.
      expect(resettledTieBreak(record, turnFirst, after, sheet)).toBeNull();
    });

    it("needs no turn holder when the sheet decides first", () => {
      const sheetFirst = {
        ...DARWIN,
        tieBreak: [
          ...(DARWIN.tieBreak ?? []),
          { key: "tour", label: "Tour", source: "currentTurn" },
        ],
      } as ScoringSpec;

      expect(
        resettledTieBreak(record, sheetFirst, after, sheet)?.winners,
      ).toEqual([id("b")]);
    });
  });

  it("leaves it to the table when a rule now needs a value nobody gave", () => {
    const withAsk = {
      ...DARWIN,
      tieBreak: [
        ...(DARWIN.tieBreak ?? []),
        { key: "jetons", label: "Le plus de jetons", source: "ask" },
      ],
    } as ScoringSpec;

    // Level in Théories now: the next rule would have to be asked.
    expect(
      resettledTieBreak(record, withAsk, after, {
        breakdowns: { a: { theories: 10 }, b: { theories: 10 } },
      }),
    ).toBeNull();
  });

  it("leaves it alone when no rule reads the app's figures", () => {
    const asked = {
      ...TOTAL,
      tieBreak: [{ key: "theories", label: "Jetons", source: "ask" }],
    } as ScoringSpec;

    expect(resettledTieBreak(record, asked, after, {})).toBeNull();
    expect(resettledTieBreak(record, TOTAL, after, {})).toBeNull();
  });

  it("leaves it alone once another group leads", () => {
    expect(
      resettledTieBreak(record, DARWIN, { a: 20, b: 19, c: 7 }, {}),
    ).toBeNull();
    expect(
      resettledTieBreak(record, DARWIN, { a: 20, b: 20, c: 20 }, {}),
    ).toBeNull();
  });

  it("leaves a crown the table picked by hand, or no record, alone", () => {
    expect(
      resettledTieBreak({ ...record, steps: [] }, DARWIN, after, {}),
    ).toBeNull();
    expect(resettledTieBreak(null, DARWIN, after, {})).toBeNull();
  });

  it("has nothing to separate on a record that never held a tie", () => {
    expect(
      resettledTieBreak(
        { ...record, tied: [id("a")] },
        DARWIN,
        { a: 20, b: 3 },
        {},
      ),
    ).toBeNull();
  });
});

describe("correctedWinners", () => {
  it("crowns the lone leader the corrected sheet names", () => {
    expect(correctedWinners(false, [id("b")], [id("a")], [id("b")])).toEqual([
      id("b"),
    ]);
  });

  it("keeps the old crown while it is still among the level leaders", () => {
    expect(correctedWinners(true, [], [id("a")], [id("a"), id("c")])).toEqual([
      id("a"),
    ]);
  });

  it("asks again once the old winner has left the lead", () => {
    expect(correctedWinners(true, [], [id("a")], [id("b"), id("c")])).toEqual(
      [],
    );
  });
});

describe("correctedTeamWinners", () => {
  const team = (n: number, members: string[], total: number, rank: number) => ({
    team: n,
    members: members.map(id),
    total,
    rank,
  });

  it("one best team on the corrected sheet is crowned, as a lone leader is", () => {
    // The table had crowned team 2 by hand; the points now name team 1 alone —
    // classic crowns a lone leader over the old pick too.
    expect(
      correctedTeamWinners(
        [team(1, ["a", "c"], 50, 1), team(2, ["b", "d"], 40, 2)],
        [id("b"), id("d")],
      ),
    ).toEqual({
      asked: false,
      candidates: [team(1, ["a", "c"], 50, 1)],
      preselected: ["a", "c"],
    });
  });

  it("level teams are asked, the team crowned before still crowned", () => {
    const level = [team(1, ["a", "c"], 45, 1), team(2, ["b", "d"], 45, 1)];

    expect(correctedTeamWinners(level, [id("b"), id("d")])).toEqual({
      asked: true,
      candidates: level,
      preselected: ["b", "d"],
    });
  });

  it("level teams none of whom was crowned before all win until picked", () => {
    const level = [
      team(1, ["a"], 45, 1),
      team(2, ["b"], 45, 1),
      team(3, ["c"], 10, 3),
    ];

    expect(correctedTeamWinners(level, [id("c")])).toEqual({
      asked: true,
      candidates: level.slice(0, 2),
      preselected: ["a", "b"],
    });
  });
});

describe("correctedTeamRanking", () => {
  const seats = [
    { playerId: id("a"), team: 1 },
    { playerId: id("b"), team: 2 },
    { playerId: id("c"), team: 1 },
    { playerId: id("d"), team: 2 },
  ];
  // Team 1 holds the most points (90 + 80), team 2 the fewest (10 + 20).
  const scores = [
    { playerId: id("a"), score: 90 },
    { playerId: id("b"), score: 10 },
    { playerId: id("c"), score: 80 },
    { playerId: id("d"), score: 20 },
  ];
  const ranks = (teams: ReturnType<typeof correctedTeamRanking>) =>
    teams?.map(t => [t.team, t.rank]);

  it("ranks the teams on their summed points when no climb was played", () => {
    expect(ranks(correctedTeamRanking(scores, seats, "lowest", null))).toEqual([
      [2, 1],
      [1, 2],
    ]);
  });

  it("ranks a climb as the end did: the crowned climber's team first", () => {
    // The climb crowned a, though his team holds the most points on a game
    // won by the fewest.
    const climb = {
      ...totalOutcome(scores, { type: "lowest" }, null),
      winners: [id("a")],
    };

    expect(ranks(correctedTeamRanking(scores, seats, "lowest", climb))).toEqual(
      [
        [1, 1],
        [2, 2],
      ],
    );
  });

  it("has no ranking for a table with an unteamed seat", () => {
    const unteamed = seats.map((s, i) => (i === 0 ? { ...s, team: null } : s));
    const climb = {
      ...totalOutcome(scores, { type: "lowest" }, null),
      winners: [id("a")],
    };

    expect(correctedTeamRanking(scores, unteamed, "lowest", null)).toBeNull();
    expect(correctedTeamRanking(scores, unteamed, "lowest", climb)).toBeNull();
  });
});
