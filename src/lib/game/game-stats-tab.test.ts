import { describe, expect, it } from "vitest";

import type {
  Boardgame,
  BoardgameId,
  Extension,
  GameStatsRecord,
  PhaseSpec,
  PlayerId,
  ScoreSheetItem,
  ScoringSpec,
  StageSpec,
} from "@/lib/domain";

import { betStats } from "./bet-stats";
import { statsSheet } from "./extensions";
import { DEFAULT_STAGE_LABEL } from "./finished-setup";
import {
  betFigures,
  categorySheetOf,
  championOf,
  comparePlayersOf,
  diceFigures,
  extensionsOf,
  gameOptions,
  ladderFigures,
  lapsPlayed,
  neighboursOf,
  phaseFigures,
  positionsOf,
  postedScores,
  tallyFigures,
  worstScoreFigures,
  zeroFinishesOf,
} from "./game-stats-tab";
import type { GlobalStats } from "./global-stats";
import { ladderProgress, rungEffort } from "./ladder-stats";
import { computeNeighbourStats } from "./neighbour-stats";
import { averageStageBreakdowns, phaseTotals } from "./phase-stats";
import {
  computeTallyAverages,
  computeTallyExits,
  tallyPointsHistogram,
} from "./tally-averages";
import { computeZeroFinishes } from "./zero-finishes";

const ANN = "ann" as PlayerId;
const BOB = "bob" as PlayerId;
const PAPAYOO = "bg-papayoo" as BoardgameId;

/** A seat at the table: who, what they finished on, and whether they won. */
function seat(playerId: PlayerId, score: number | null, isWinner = false) {
  return {
    playerId,
    score,
    isWinner,
    name: playerId,
    seatOrder: 0,
    team: null,
  };
}

/** A party of Papayoo with nothing in it, filled in by each test. */
function party(over: Partial<GameStatsRecord> = {}): GameStatsRecord {
  return {
    boardgameName: "Papayoo",
    boardgameId: PAPAYOO,
    gameId: "g-1" as GameStatsRecord["gameId"],
    endedAt: "2026-12-01T20:00:00.000Z",
    diceRolls: [],
    turns: [],
    players: [],
    dice: null,
    mode: "classic",
    ...over,
  };
}

/** A party Ann won on the lower total. */
const LOW_WIN = party({ players: [seat(ANN, 0, true), seat(BOB, 250)] });

/** A turn, all that tells a party played in the app from one keyed in. */
const TURN = {
  playerId: ANN,
  round: 1,
  durationS: 30,
  pauseDurationS: 0,
  overtimeS: 0,
};

/** How a game won on the lower total is scored. */
const LOWEST: ScoringSpec = {
  timing: "final",
  entry: "total",
  winCondition: { type: "lowest" },
};

describe("gameOptions", () => {
  it("offers each game once, as a picker option", () => {
    const catan = party({
      boardgameId: "bg-catan" as BoardgameId,
      boardgameName: "Catan",
    });

    expect(gameOptions([LOW_WIN, catan, LOW_WIN])).toEqual([
      { value: "bg-catan", label: "Catan" },
      { value: PAPAYOO, label: "Papayoo" },
    ]);
  });
});

describe("diceFigures", () => {
  it("reads the dice off the first party rolled, and pools every roll", () => {
    const dice = { count: 2, sides: 6 };
    const scope = [
      party({ diceRolls: [3] }),
      party({ dice, diceRolls: [7, 8] }),
    ];

    expect(diceFigures(scope)).toEqual({ spec: dice, rolls: [3, 7, 8] });
  });

  it("has no dice on a game rolled with none", () => {
    expect(diceFigures([LOW_WIN])).toEqual({ spec: null, rolls: [] });
  });
});

describe("postedScores", () => {
  it("lists every final score, leaving out the seats with none", () => {
    const unscored = party({ players: [seat(ANN, null)] });

    expect(postedScores([LOW_WIN, unscored])).toEqual([0, 250]);
  });
});

describe("lapsPlayed", () => {
  it("counts the laps of the parties played in the app only", () => {
    const scope = [
      party({ turns: [TURN], rounds: 7 }),
      party({ turns: [TURN] }),
      party({ rounds: 1 }),
    ];

    expect(lapsPlayed(scope)).toEqual([7, 1]);
  });
});

describe("extensionsOf", () => {
  it("keeps the extensions of the game in view", () => {
    const mine = { id: "x-1", baseGameId: PAPAYOO } as Extension;
    const other = { id: "x-2", baseGameId: "bg-catan" } as Extension;

    expect(extensionsOf([mine, other], PAPAYOO)).toEqual([mine]);
  });
});

describe("categorySheetOf", () => {
  const sheet: ScoreSheetItem[] = [{ key: "bears", label: "Ours" }];
  const categories: ScoringSpec = { ...LOWEST, entry: "categories", sheet };

  it("reads a category game on its sheet, extensions included", () => {
    expect(categorySheetOf({ scoring: categories }, [])).toEqual(
      statsSheet(sheet, []),
    );
  });

  it("has no sheet on a game scored otherwise, or not at all", () => {
    const sheetless: ScoringSpec = { ...LOWEST, entry: "categories" };

    expect(categorySheetOf(null, [])).toBeNull();
    expect(categorySheetOf({ scoring: null }, [])).toBeNull();
    expect(categorySheetOf({ scoring: LOWEST }, [])).toBeNull();
    expect(categorySheetOf({ scoring: sheetless }, [])).toBeNull();
  });
});

describe("positionsOf", () => {
  it("places each player on a scored game", () => {
    const positions = positionsOf([LOW_WIN], LOWEST);

    expect(positions?.size).toBe(2);
  });

  it("ranks nobody on an unscored game, nor without a party", () => {
    expect(positionsOf([LOW_WIN], null)).toBeNull();
    expect(positionsOf([], LOWEST)).toBeNull();
  });
});

describe("neighboursOf", () => {
  it("weighs the neighbours on a game scored in piles", () => {
    const pairs: ScoringSpec = { ...LOWEST, entry: "pairs" };

    expect(neighboursOf([LOW_WIN], pairs)).toEqual(
      computeNeighbourStats([LOW_WIN], "lowest"),
    );
  });

  it("has no neighbours to weigh anywhere else", () => {
    expect(neighboursOf([LOW_WIN], LOWEST)).toBeNull();
    expect(neighboursOf([LOW_WIN], null)).toBeNull();
  });
});

/** A game counted manche by manche, as Odin is. */
const MANCHES: StageSpec = { label: "Manche", advance: "manual" };

describe("ladderFigures", () => {
  it("reads the climb of a laddered game, rungs lower-cased", () => {
    const stages = {
      ...MANCHES,
      ladder: { label: "Phase", steps: ["1", "2", "3"] },
    };

    expect(ladderFigures(stages, [LOW_WIN])).toEqual({
      label: "phase",
      top: 3,
      points: ladderProgress([LOW_WIN], 3),
      efforts: rungEffort([LOW_WIN], 3),
    });
  });

  it("has no climb on a game with no ladder", () => {
    expect(ladderFigures(null, [])).toBeNull();
    expect(ladderFigures(MANCHES, [])).toBeNull();
  });
});

describe("betFigures", () => {
  const bet = {
    win: 10,
    hedgedWin: 5,
    missPerTrick: 2,
    tricks: 5,
    hedgeLabel: "Luz",
  };

  it("reads the bets over the manches the game is played in", () => {
    const stages = { ...MANCHES, label: "Donne", bet, count: 4 };

    expect(betFigures(stages, [LOW_WIN])).toEqual({
      stats: betStats([LOW_WIN], bet, 4),
      stageLabel: "Donne",
      hedgeLabel: "Luz",
    });
  });

  it("counts a single manche when the game sets no count", () => {
    expect(betFigures({ ...MANCHES, bet }, [LOW_WIN])?.stats).toEqual(
      betStats([LOW_WIN], bet, 1),
    );
  });

  it("has no bets on a game not played on them", () => {
    expect(betFigures(null, [])).toBeNull();
    expect(betFigures(MANCHES, [])).toBeNull();
  });
});

describe("tallyFigures", () => {
  it("reads a game counted manche by manche", () => {
    const stages = { ...MANCHES, pointsStep: 5 };

    expect(tallyFigures(stages, [LOW_WIN])).toEqual({
      averages: computeTallyAverages([LOW_WIN]),
      exits: computeTallyExits([LOW_WIN]),
      histogram: tallyPointsHistogram([LOW_WIN], 5),
      ladder: null,
      bet: null,
      stageLabel: "Manche",
    });
  });

  it("goes point by point when the game sets no step", () => {
    expect(tallyFigures(MANCHES, [LOW_WIN])?.histogram).toEqual(
      tallyPointsHistogram([LOW_WIN], 1),
    );
  });

  it("has no manche figures on a game counted otherwise", () => {
    const calendar: StageSpec = { label: "Manche", advance: "schedule" };

    expect(tallyFigures(undefined, [])).toBeNull();
    expect(tallyFigures(null, [])).toBeNull();
    expect(tallyFigures(calendar, [])).toBeNull();
  });
});

describe("worstScoreFigures", () => {
  const papayoo = { id: PAPAYOO, name: "Papayoo", scoring: LOWEST };

  it("lists the worst totals of a game won on the lower one", () => {
    const view = worstScoreFigures(papayoo, [LOW_WIN]);

    expect(view?.name).toBe("Papayoo");
    expect(view?.slices).toHaveLength(1);
    expect(view?.slices[0]?.playerCount).toBeNull();
    expect(view?.slices[0]?.note).toBeNull();
  });

  it("cuts them by table size where the seat count moves the total", () => {
    const sensitive = {
      ...papayoo,
      scoring: { ...LOWEST, playerCountSensitive: true },
    };

    expect(
      worstScoreFigures(sensitive, [LOW_WIN])?.slices[0]?.playerCount,
    ).toBe(2);
  });

  it("has none to show without a party, or where a worst total says nothing", () => {
    const highest: ScoringSpec = {
      ...LOWEST,
      winCondition: { type: "highest" },
    };

    expect(worstScoreFigures(papayoo, [])).toBeNull();
    expect(worstScoreFigures(null, [LOW_WIN])).toBeNull();
    expect(worstScoreFigures({ ...papayoo, scoring: null }, [])).toBeNull();
    expect(worstScoreFigures({ ...papayoo, scoring: highest }, [])).toBeNull();
  });
});

describe("zeroFinishesOf", () => {
  it("counts who finished at nothing, on a game sharing out one pile", () => {
    const pile = { scoring: { ...LOWEST, totalSum: 250 } };

    expect(zeroFinishesOf(pile, [LOW_WIN])).toEqual(
      computeZeroFinishes([LOW_WIN]),
    );
  });

  it("counts nothing on any other game", () => {
    expect(zeroFinishesOf(null, [LOW_WIN])).toEqual([]);
    expect(zeroFinishesOf({ scoring: null }, [LOW_WIN])).toEqual([]);
    expect(zeroFinishesOf({ scoring: LOWEST }, [LOW_WIN])).toEqual([]);
  });
});

describe("phaseFigures", () => {
  const phases: PhaseSpec[] = [
    { key: "action", label: "Action", mode: "sequential", clock: "turnTimer" },
  ];
  const timed = party({
    phaseTimes: [{ stage: 1, phaseKey: "action", durationS: 90 }],
  });
  const untimed = party({ phaseTimes: [] });

  it("reads the phase clocks of the parties that timed them", () => {
    const game: Pick<Boardgame, "phases" | "stages"> = {
      phases,
      stages: { label: "Génération", advance: "pass" },
    };

    expect(phaseFigures(game, [timed, untimed, LOW_WIN])).toEqual({
      totals: phaseTotals(timed.phaseTimes ?? [], phases, 1),
      stages: averageStageBreakdowns([timed.phaseTimes ?? []], phases),
      specs: phases,
      stageLabel: "Génération",
    });
  });

  it("calls a stage by its default name on a game that names none", () => {
    expect(phaseFigures({ phases, stages: null }, [timed])?.stageLabel).toBe(
      DEFAULT_STAGE_LABEL,
    );
  });

  it("has nothing to show without phases, or while none was timed", () => {
    expect(phaseFigures(null, [timed])).toBeNull();
    expect(phaseFigures({ phases: null, stages: null }, [timed])).toBeNull();
    expect(phaseFigures({ phases, stages: null }, [untimed])).toBeNull();
  });
});

describe("comparePlayersOf", () => {
  const options = [{ id: ANN, name: "Ann" }];

  it("names each picked player, as the filter offers them", () => {
    expect(comparePlayersOf([ANN, BOB], options)).toEqual([
      { id: ANN, name: "Ann" },
      { id: BOB, name: "?" },
    ]);
  });

  it("compares nobody while nobody is picked", () => {
    expect(comparePlayersOf([], options)).toBeUndefined();
  });
});

describe("championOf", () => {
  /** One player's line on the game, reduced to what crowns a champion. */
  function line(name: string, wins: number) {
    return { name, wins } as GlobalStats["players"][number];
  }

  it("crowns the most wins, the first listed on a tie", () => {
    const ann = line("Ann", 3);

    expect(championOf([line("Bob", 1), ann, line("Cid", 3)], [{}])).toBe(ann);
  });

  it("crowns nobody while nobody has won", () => {
    expect(championOf([line("Bob", 0)], [{}])).toBeNull();
    expect(championOf([], [])).toBeNull();
  });

  it("crowns nobody level at the top of a game won by a camp", () => {
    const ann = line("Ann", 2);

    expect(championOf([ann, line("Bob", 2)], [{ camps: true }])).toBeNull();
    expect(championOf([ann, line("Bob", 1)], [{ camps: true }])).toBe(ann);
  });

  it("crowns nobody on a game the table wins together", () => {
    expect(championOf([line("Ann", 2)], [{ cooperative: true }])).toBeNull();
  });
});
