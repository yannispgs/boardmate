import { describe, expect, it } from "vitest";

import type {
  Boardgame,
  BoardgameId,
  GameId,
  GameStatsRecord,
  PlayedExtension,
  PlayerId,
  ScoringSpec,
} from "@/lib/domain";
import {
  boardSizes,
  boardTabs,
  recordBoard,
  recordFigure,
  scenarioLabel,
  sizeLabel,
  sizeShort,
  tabLabel,
  targetLong,
  targetShort,
} from "./record-board";

const GAME = "bg-1" as BoardgameId;
const OTHER_GAME = "bg-2" as BoardgameId;

const ann = "p-ann" as PlayerId;
const bob = "p-bob" as PlayerId;
const cat = "p-cat" as PlayerId;

const NAMES: Readonly<Record<string, string>> = {
  [ann]: "Ann",
  [bob]: "Bob",
  [cat]: "Cat",
};

/** The plainest scored game there is: one total per player, highest wins. */
const HIGHEST: ScoringSpec = {
  timing: "final",
  entry: "total",
  stopCondition: null,
  winCondition: { type: "highest" },
};

const LOWEST: ScoringSpec = { ...HIGHEST, winCondition: { type: "lowest" } };

/** A game raced towards a score the biggest total takes (Catan, Splendor). */
const RACE: ScoringSpec = {
  timing: "live",
  entry: "total",
  stopCondition: { type: "scoreTarget", field: "pointsToWin" },
  winCondition: { type: "highest" },
};

const MARINS: PlayedExtension = { name: "Marins", scenarioName: null };

/** The boardgame as the board reads it — only four fields of it matter. */
function boardgame(
  scoring: ScoringSpec | null,
  range: [number, number] | null = null,
): Pick<Boardgame, "id" | "minPlayers" | "maxPlayers" | "scoring"> {
  return {
    id: GAME,
    minPlayers: range === null ? null : range[0],
    maxPlayers: range === null ? null : range[1],
    scoring,
  };
}

/** A finished party, written the short way the tests read best in. */
function party(
  id: string,
  scores: Array<[PlayerId, number | null]>,
  extra: Readonly<{
    boardgameId?: BoardgameId;
    extensions?: PlayedExtension[];
    winners?: PlayerId[];
    rounds?: number;
    target?: number | null;
    /** A party keyed in after the fact logs no turn — and never raced. */
    played?: boolean;
  }> = {},
): GameStatsRecord {
  const winners = extra.winners ?? [];

  return {
    gameId: id as GameId,
    boardgameId: extra.boardgameId ?? GAME,
    boardgameName: "Jeu",
    mode: "classic",
    dice: null,
    endedAt: null,
    rounds: extra.rounds ?? 1,
    winThreshold: extra.target === undefined ? null : extra.target,
    // Left out entirely rather than defaulted to `[]`: the adapter always sets
    // it, but the field is optional and a party read without it must land in
    // the base game's basket all the same.
    ...(extra.extensions === undefined ? {} : { extensions: extra.extensions }),
    players: scores.map(([playerId, score], seatOrder) => ({
      playerId,
      name: NAMES[playerId],
      seatOrder,
      team: null,
      isWinner: winners.includes(playerId),
      score,
    })),
    turns:
      extra.played === false
        ? []
        : [
            {
              playerId: scores[0][0],
              round: 1,
              durationS: 30,
              pauseDurationS: 0,
              overtimeS: 0,
            },
          ],
    diceRolls: [],
  };
}

/** The single tab of a board that has no extension in play. */
function onlyTab(board: ReturnType<typeof recordBoard>) {
  return board.tabs[0];
}

describe("tabLabel", () => {
  it("names the base game rather than leaving its tab blank", () => {
    expect(tabLabel("")).toBe("Jeu de base");
    expect(tabLabel("Marins")).toBe("Marins");
  });
});

describe("sizeLabel", () => {
  it("says which table size, or that the game answers to one figure", () => {
    expect(sizeLabel(4)).toBe("4 joueurs");
    expect(sizeLabel(null)).toBe("Toutes tailles");
  });
});

describe("scenarioLabel", () => {
  it("names the map a race was laid out on, or nothing when it had none", () => {
    expect(scenarioLabel([])).toBeNull();
    expect(scenarioLabel([MARINS])).toBeNull();
    expect(
      scenarioLabel([{ name: "Marins", scenarioName: "Les quatre îles" }]),
    ).toBe("Les quatre îles");
    expect(
      scenarioLabel([
        { name: "Marins", scenarioName: "Les quatre îles" },
        { name: "Villes", scenarioName: "Le désert" },
      ]),
    ).toBe("Les quatre îles + Le désert");
  });
});

describe("the grid's short labels", () => {
  it("shrinks a table size to the left rail, and says nothing of none", () => {
    expect(sizeShort(3)).toBe("3J");
    expect(sizeShort(null)).toBe("");
  });

  it("shrinks a finish line for the rail, and spells it out elsewhere", () => {
    expect(targetShort(15)).toBe("15P");
    expect(targetLong(15)).toBe("objectif 15 points");
  });
});

describe("boardSizes", () => {
  it("offers what the box allows and what was actually played", () => {
    // Forêt Mixte is declared 2–4 and has a party at 5: bounding the grid by
    // the box would hide a record somebody really holds.
    expect(boardSizes({ minPlayers: 2, maxPlayers: 4 }, [5, 3])).toEqual([
      2, 3, 4, 5,
    ]);
  });

  it("falls back to the sizes played when the box declares no range", () => {
    expect(
      boardSizes({ minPlayers: null, maxPlayers: null }, [3, 3, 5]),
    ).toEqual([3, 5]);
  });
});

describe("boardTabs", () => {
  it("opens on the base game, then every extension the game declares", () => {
    expect(boardTabs(["Marins", "Villes"], [])).toEqual([
      "",
      "Marins",
      "Villes",
    ]);
  });

  it("adds a combination that was played but never declared as one", () => {
    expect(boardTabs(["Marins"], ["", "Marins", "Marins + Villes"])).toEqual([
      "",
      "Marins",
      "Marins + Villes",
    ]);
  });
});

describe("recordBoard — what a game keeps at all", () => {
  it("keeps a score record on a plainly scored game, and nothing else", () => {
    expect(
      recordBoard({
        boardgame: boardgame(HIGHEST),
        extensions: [],
        records: [],
      }).metrics,
    ).toEqual(["score"]);
  });

  it("keeps only the laps on a race that silenced its scores (Catan)", () => {
    const board = recordBoard({
      boardgame: boardgame({ ...RACE, trackRecords: false }),
      extensions: [],
      records: [],
    });

    expect(board.metrics).toEqual(["speed"]);
  });

  // Splendor declares nothing at all, and still holds no score record: it stops
  // the moment somebody reaches the target, so every winner posts that figure
  // give or take one lap's overshoot. Being a race is reason enough.
  it("keeps only the laps on a race that declared nothing (Splendor)", () => {
    const board = recordBoard({
      boardgame: boardgame(RACE),
      extensions: [],
      records: [],
    });

    expect(board.metrics).toEqual(["speed"]);
  });

  it("keeps nothing at all on a game that compares neither (Papayoo)", () => {
    const board = recordBoard({
      boardgame: boardgame({ ...LOWEST, trackRecords: false }),
      extensions: [],
      records: [],
    });

    expect(board.metrics).toEqual([]);
  });

  it("keeps nothing on a game that isn't scored", () => {
    expect(
      recordBoard({ boardgame: boardgame(null), extensions: [], records: [] })
        .metrics,
    ).toEqual([]);
  });
});

describe("recordBoard — the score marks", () => {
  it("crowns the best figure posted, and lists where everyone stands", () => {
    const board = recordBoard({
      boardgame: boardgame(HIGHEST),
      extensions: [],
      records: [
        party("g-1", [
          [ann, 90],
          [bob, 40],
        ]),
        party("g-2", [
          [ann, 70],
          [bob, 110],
        ]),
      ],
    });
    const row = onlyTab(board).rows[0];

    expect(row.label).toBe("Toutes tailles");
    expect(row.parties).toBe(2);
    expect(row.entries).toHaveLength(1);

    const entry = row.entries[0];

    expect(entry.metric).toBe("score");
    expect(entry.label).toBeNull();
    expect(entry.target).toBeNull();
    expect(entry.parties).toBe(2);
    expect(entry.value).toBe(110);
    expect(entry.holders).toEqual(["Bob"]);
    expect(entry.bests).toEqual([
      { playerId: bob, name: "Bob", value: 110, parties: 2 },
      { playerId: ann, name: "Ann", value: 90, parties: 2 },
    ]);
  });

  it("reads the small end of the scale on a game won by scoring little", () => {
    const board = recordBoard({
      boardgame: boardgame(LOWEST),
      extensions: [],
      records: [
        party("g-1", [
          [ann, 90],
          [bob, 40],
        ]),
      ],
    });
    const entry = onlyTab(board).rows[0].entries[0];

    expect(entry.value).toBe(40);
    expect(entry.bests.map(b => b.name)).toEqual(["Bob", "Ann"]);
  });

  it("keeps each player's own best across his parties, not his latest", () => {
    const board = recordBoard({
      boardgame: boardgame(LOWEST),
      extensions: [],
      records: [
        party("g-1", [
          [ann, 90],
          [bob, 40],
        ]),
        party("g-2", [
          [ann, 20],
          [bob, 60],
        ]),
      ],
    });
    const entry = onlyTab(board).rows[0].entries[0];

    expect(entry.value).toBe(20);
    expect(entry.bests).toEqual([
      { playerId: ann, name: "Ann", value: 20, parties: 2 },
      { playerId: bob, name: "Bob", value: 40, parties: 2 },
    ]);
  });

  it("names every player level on the mark, not just the first of them", () => {
    const board = recordBoard({
      boardgame: boardgame(HIGHEST),
      extensions: [],
      records: [
        party("g-1", [
          [ann, 90],
          [bob, 90],
        ]),
      ],
    });

    expect(onlyTab(board).rows[0].entries[0].holders).toEqual(["Ann", "Bob"]);
  });

  it("ignores a seat left unscored rather than reading it as a nought", () => {
    const board = recordBoard({
      boardgame: boardgame(LOWEST),
      extensions: [],
      records: [
        party("g-1", [
          [ann, 90],
          [bob, null],
        ]),
      ],
    });
    const entry = onlyTab(board).rows[0].entries[0];

    expect(entry.value).toBe(90);
    expect(entry.bests.map(b => b.name)).toEqual(["Ann"]);
  });

  it("leaves a cell nobody has played unattributed", () => {
    const board = recordBoard({
      boardgame: boardgame(HIGHEST),
      extensions: [],
      records: [],
    });
    const row = onlyTab(board).rows[0];

    expect(row.parties).toBe(0);
    expect(row.entries).toEqual([]);
  });

  it("never reads a party of another game into this one's board", () => {
    const board = recordBoard({
      boardgame: boardgame(HIGHEST),
      extensions: [],
      records: [party("g-1", [[ann, 90]], { boardgameId: OTHER_GAME })],
    });

    expect(onlyTab(board).rows[0].parties).toBe(0);
  });
});

describe("recordBoard — the grid", () => {
  it("splits by table size only where the game says its scale moves", () => {
    const board = recordBoard({
      boardgame: boardgame({ ...HIGHEST, playerCountSensitive: true }, [2, 3]),
      extensions: [],
      records: [
        party("g-1", [
          [ann, 90],
          [bob, 40],
        ]),
        party("g-2", [
          [ann, 50],
          [bob, 60],
          [cat, 200],
        ]),
      ],
    });
    const rows = onlyTab(board).rows;

    expect(rows.map(r => r.label)).toEqual(["2 joueurs", "3 joueurs"]);
    expect(rows[0].entries[0].value).toBe(90);
    expect(rows[1].entries[0].value).toBe(200);
  });

  it("reads a game whose scale doesn't move on one line for every table", () => {
    const board = recordBoard({
      boardgame: boardgame(HIGHEST, [2, 4]),
      extensions: [],
      records: [
        party("g-1", [
          [ann, 90],
          [bob, 40],
        ]),
      ],
    });
    const rows = onlyTab(board).rows;

    expect(rows).toHaveLength(1);
    expect(rows[0].playerCount).toBeNull();
    expect(rows[0].entries[0].value).toBe(90);
  });

  it("gives an extension its own tab, declared or merely played", () => {
    const board = recordBoard({
      boardgame: boardgame(HIGHEST),
      extensions: ["Marins"],
      records: [
        party("g-1", [[ann, 90]]),
        party("g-2", [[bob, 200]], { extensions: [MARINS] }),
      ],
    });

    expect(board.tabs.map(t => t.label)).toEqual(["Jeu de base", "Marins"]);
    // The 200 made with Marins never lands in the base game's cell: that board
    // hands out points the base game never had.
    expect(board.tabs[0].rows[0].entries[0].value).toBe(90);
    expect(board.tabs[1].rows[0].entries[0].value).toBe(200);
  });

  it("shows a declared extension nobody has played as up for grabs", () => {
    const board = recordBoard({
      boardgame: boardgame(HIGHEST),
      extensions: ["Océanie"],
      records: [party("g-1", [[ann, 90]])],
    });

    expect(board.tabs[1].label).toBe("Océanie");
    expect(board.tabs[1].rows[0].parties).toBe(0);
    expect(board.tabs[1].rows[0].entries).toEqual([]);
  });
});

describe("recordBoard — the speed marks", () => {
  const catan = boardgame({ ...RACE, trackRecords: false });

  it("crowns the fewest laps, one line per finish line", () => {
    const board = recordBoard({
      boardgame: catan,
      extensions: [],
      // Filed in the order they were played, longest finish line first.
      records: [
        party("g-1", [[cat, 15]], { winners: [cat], rounds: 7, target: 15 }),
        party("g-2", [[ann, 10]], { winners: [ann], rounds: 12, target: 10 }),
        party("g-3", [[bob, 10]], { winners: [bob], rounds: 9, target: 10 }),
        party("g-4", [[cat, 12]], { winners: [cat], rounds: 4, target: 12 }),
      ],
    });
    const entries = onlyTab(board).rows[0].entries;

    // Read back climbing, whatever order they were played in.
    expect(entries.map(e => e.target)).toEqual([10, 12, 15]);
    expect(entries.map(e => e.label)).toEqual([null, null, null]);
    // Each course counts the parties run on it, not the ones run at its table.
    expect(entries.map(e => e.parties)).toEqual([2, 1, 1]);
    expect(entries[0].value).toBe(9);
    expect(entries[0].holders).toEqual(["Bob"]);
    expect(entries[0].bests).toEqual([
      { playerId: bob, name: "Bob", value: 9, parties: 1 },
      { playerId: ann, name: "Ann", value: 12, parties: 1 },
    ]);
    // A shorter race to another line takes nothing off the one above.
    expect(entries[1].value).toBe(4);
  });

  it("splits the lines of a cell by scenario, while sharing its tab", () => {
    const isles: PlayedExtension = {
      name: "Marins",
      scenarioName: "Les quatre îles",
    };
    const desert: PlayedExtension = {
      name: "Marins",
      scenarioName: "Le désert",
    };
    const board = recordBoard({
      boardgame: catan,
      extensions: ["Marins"],
      records: [
        party("g-1", [[ann, 14]], {
          winners: [ann],
          rounds: 11,
          target: 14,
          extensions: [isles],
        }),
        party("g-2", [[bob, 14]], {
          winners: [bob],
          rounds: 8,
          target: 14,
          extensions: [desert],
        }),
      ],
    });
    const marins = board.tabs[1];

    expect(marins.label).toBe("Marins");
    expect(marins.rows[0].entries.map(e => e.label)).toEqual([
      "Les quatre îles",
      "Le désert",
    ]);
    // Same finish line, two maps: the target alone would fold them into one.
    expect(marins.rows[0].entries.map(e => e.target)).toEqual([14, 14]);
  });

  it("names the course by its finish line alone when it has no scenario", () => {
    const board = recordBoard({
      boardgame: catan,
      extensions: ["Marins"],
      records: [
        party("g-1", [[ann, 10]], {
          winners: [ann],
          rounds: 9,
          target: 10,
          extensions: [MARINS],
        }),
      ],
    });

    const entry = board.tabs[1].rows[0].entries[0];

    expect(entry.label).toBeNull();
    expect(entry.target).toBe(10);
  });

  it("credits the laps to whoever reached the target, runners-up aside", () => {
    const board = recordBoard({
      boardgame: catan,
      extensions: [],
      records: [
        party(
          "g-1",
          [
            [ann, 10],
            [bob, 7],
          ],
          { winners: [ann], rounds: 9, target: 10 },
        ),
      ],
    });

    expect(onlyTab(board).rows[0].entries[0].bests).toEqual([
      { playerId: ann, name: "Ann", value: 9, parties: 1 },
    ]);
  });

  it("shares the mark when the victory was shared", () => {
    const board = recordBoard({
      boardgame: catan,
      extensions: [],
      records: [
        party(
          "g-1",
          [
            [ann, 10],
            [bob, 10],
          ],
          { winners: [ann, bob], rounds: 9, target: 10 },
        ),
      ],
    });

    expect(onlyTab(board).rows[0].entries[0].holders).toEqual(["Ann", "Bob"]);
  });

  it("leaves out a party keyed in after the fact, which never raced", () => {
    const board = recordBoard({
      boardgame: catan,
      extensions: [],
      records: [
        party("g-1", [[ann, 10]], {
          winners: [ann],
          rounds: 1,
          target: 10,
          played: false,
        }),
      ],
    });
    const row = onlyTab(board).rows[0];

    // It still counts as a party played on the game — it just holds no mark.
    expect(row.parties).toBe(1);
    expect(row.entries).toEqual([]);
  });

  it("leaves out a race whose finish line was never recorded", () => {
    const board = recordBoard({
      boardgame: catan,
      extensions: [],
      records: [
        party("g-1", [[ann, 10]], { winners: [ann], rounds: 9, target: null }),
      ],
    });

    expect(onlyTab(board).rows[0].entries).toEqual([]);
  });
});

describe("recordBoard on a laddered game", () => {
  const PHASE_10: ScoringSpec = {
    ...LOWEST,
    trackRecords: false,
    extraRecords: ["heaviestStage", "lowestWin"],
  };
  const LADDER = {
    label: "Manche",
    advance: "manual" as const,
    ladder: { label: "Phase", steps: ["x", "y"] },
  };

  function climbed(
    id: string,
    manches: number,
    heaviest: number,
    winnerScore: number,
  ): GameStatsRecord {
    const record = party(
      id,
      [
        [ann, winnerScore],
        [bob, 90],
      ],
      { winners: [ann] },
    );

    // Ann clears a rung every manche from the second on, and goes out last;
    // Bob takes `heaviest` once.
    record.stageScores = Array.from({ length: manches }, (_unused, i) => [
      {
        stage: i + 1,
        playerId: ann,
        points: 0,
        cleared: i + 1 > manches - 2,
      },
      {
        stage: i + 1,
        playerId: bob,
        points: i === 0 ? heaviest : 5,
        cleared: false,
      },
    ]).flat();

    return record;
  }

  it("races the ladder in manches and keeps the game's own records", () => {
    const board = recordBoard({
      boardgame: { ...boardgame(PHASE_10), stages: LADDER },
      extensions: [],
      records: [climbed("slow", 4, 60, 30), climbed("fast", 3, 120, 25)],
    });

    expect(board.metrics).toEqual(["speed", "heaviestStage", "lowestWin"]);
    expect(
      onlyTab(board).rows[0].entries.map(entry => ({
        metric: entry.metric,
        unit: entry.unit,
        target: entry.target,
        value: entry.value,
        holders: entry.holders,
      })),
    ).toEqual([
      {
        metric: "speed",
        unit: "manche",
        target: null,
        value: 3,
        holders: ["Ann"],
      },
      {
        metric: "heaviestStage",
        unit: "point",
        target: null,
        value: 120,
        holders: ["Bob"],
      },
      {
        metric: "lowestWin",
        unit: "point",
        target: null,
        value: 25,
        holders: ["Ann"],
      },
    ]);
  });

  it("counts the records of a game played on bets in bets", () => {
    const board = recordBoard({
      boardgame: boardgame({
        ...LOWEST,
        extraRecords: ["worstStage", "betsWon", "betStreak"],
      }),
      extensions: [],
      records: [climbed("bets", 2, 10, 0)],
    });

    expect(
      onlyTab(board).rows[0].entries.flatMap(entry =>
        entry.metric === "score"
          ? []
          : [{ metric: entry.metric, unit: entry.unit, value: entry.value }],
      ),
    ).toEqual([
      { metric: "worstStage", unit: "point", value: 0 },
      { metric: "betsWon", unit: "pari", value: 2 },
      { metric: "betStreak", unit: "pari", value: 2 },
    ]);
  });

  it("leaves a cell nobody played empty of the game's own records", () => {
    const board = recordBoard({
      boardgame: { ...boardgame(PHASE_10), stages: LADDER },
      extensions: [],
      records: [],
    });

    expect(onlyTab(board).rows[0].entries).toEqual([]);
  });
});

describe("recordFigure", () => {
  it("says a mark in its unit, plural past one", () => {
    expect(recordFigure(1, "tour")).toBe("1 tour");
    expect(recordFigure(12, "manche")).toBe("12 manches");
    expect(recordFigure(40, "point")).toBe("40 points");
    expect(recordFigure(-10, "point")).toBe("-10 points");
    expect(recordFigure(4, "pari")).toBe("4 paris");
  });
});
