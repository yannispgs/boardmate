/**
 * What the « Jeux » tab of the stats screen reads off one game: the figures
 * each of its sections draws, over the parties the filters leave.
 *
 * Every function answers for one section and says « nothing to show » the
 * same way the section expects it (null or an empty list), so the components
 * only decide where things go. Pure: no vendor types, unit-tested.
 */

import type {
  Boardgame,
  BoardgameId,
  DiceSpec,
  Extension,
  GameStatsRecord,
  PhaseSpec,
  PlayerId,
  ScoreSheetItem,
  ScoringSpec,
  StageSpec,
} from "@/lib/domain";

import { type BetStats, betStats } from "./bet-stats";
import { statsSheet } from "./extensions";
import { DEFAULT_STAGE_LABEL } from "./finished-setup";
import { boardgameOptions, type GlobalStats } from "./global-stats";
import {
  type LadderProgressPoint,
  ladderProgress,
  type RungEffort,
  rungEffort,
} from "./ladder-stats";
import { computeNeighbourStats, type NeighbourBoard } from "./neighbour-stats";
import {
  averageStageBreakdowns,
  type PhaseTotal,
  phaseTotals,
  type StageBreakdown,
} from "./phase-stats";
import { type PositionIndex, positionIndexes } from "./position-index";
import { scoreDirectionOf, winnerDirection } from "./scoring";
import {
  computeTallyAverages,
  computeTallyExits,
  type TallyAverages,
  type TallyExitStat,
  type TallyPointsBar,
  tallyPointsHistogram,
} from "./tally-averages";
import {
  tracksWorstScores,
  type WorstScoreSlice,
  worstScoreSlices,
} from "./worst-scores";
import { computeZeroFinishes, type ZeroFinishStat } from "./zero-finishes";

/** Distinct boardgames present in the records, sorted by name. */
export function gameOptions(
  records: GameStatsRecord[],
): Array<{ value: string; label: string }> {
  return boardgameOptions(records).map(game => ({
    value: game.id,
    label: game.name,
  }));
}

/** The dice a game is rolled with, and every roll across the parties. */
export interface DiceFigures {
  spec: DiceSpec | null;
  rolls: number[];
}

/** Dice games: aggregate every roll across the parties in scope. */
export function diceFigures(scope: GameStatsRecord[]): DiceFigures {
  const spec = scope.find(g => g.dice)?.dice ?? null;

  return { spec, rolls: scope.flatMap(g => g.diceRolls) };
}

/**
 * The final scores recorded across the parties in scope (drives the
 * distribution chart).
 */
export function postedScores(scope: GameStatsRecord[]): number[] {
  return scope
    .flatMap(g => g.players)
    .map(p => p.score)
    .filter((s): s is number => s !== null);
}

/**
 * The laps each party took, on a game raced rather than out-scored (Catan).
 * Only the parties actually played through the app count — one keyed in after
 * the fact never left the first lap, and would plant a phantom « 1 tour » at
 * the fast end of the chart.
 */
export function lapsPlayed(scope: GameStatsRecord[]): number[] {
  return scope.filter(g => g.turns.length > 0).map(g => g.rounds ?? 1);
}

/** The played extensions that belong to the game in view. */
export function extensionsOf(played: Extension[], gameId: string): Extension[] {
  return played.filter(e => e.baseGameId === gameId);
}

/**
 * Category games (Cascadia): every line a party may have been scored on — its
 * extensions' included. Null for a game not scored by category.
 */
export function categorySheetOf(
  boardgame: Pick<Boardgame, "scoring"> | null,
  extensions: Extension[],
): ScoreSheetItem[] | null {
  return boardgame?.scoring?.entry === "categories" &&
    boardgame.scoring.sheet !== undefined
    ? statsSheet(boardgame.scoring.sheet, extensions)
    : null;
}

/**
 * Where each player tends to finish — only on one game that keeps scores:
 * « Tous les jeux » mixes games won high and low, and a game with no score
 * ranks nobody, so both leave the list to its win rate alone.
 */
export function positionsOf(
  scope: GameStatsRecord[],
  scoring: ScoringSpec | null,
): Map<PlayerId, PositionIndex> | null {
  if (scoring === null) {
    return null;
  }

  const indexes = positionIndexes(scope, scoreDirectionOf(scoring));

  return indexes.size > 0 ? indexes : null;
}

/**
 * Games whose points are shared in piles (Splito): the seat is half the score,
 * so « on perd quand il est à côté de nous » is a rule of the game and not a
 * superstition. Null everywhere else, where a neighbour is just the player
 * whose turn comes next.
 */
export function neighboursOf(
  scope: GameStatsRecord[],
  scoring: ScoringSpec | null,
): NeighbourBoard | null {
  return scoring?.entry === "pairs"
    ? computeNeighbourStats(scope, scoreDirectionOf(scoring))
    : null;
}

/** A laddered game's average climb, and what to call and scale it by. */
export interface LadderFigures {
  /** What one rung is called, lower-cased (« phase »). */
  label: string;
  top: number;
  points: LadderProgressPoint[];
  efforts: RungEffort[];
}

/** The climb figures of a laddered game (Phase 10), null for any other. */
export function ladderFigures(
  stages: StageSpec | null,
  records: readonly GameStatsRecord[],
): LadderFigures | null {
  const ladder = stages?.ladder;

  if (ladder === undefined) {
    return null;
  }

  return {
    label: ladder.label.toLowerCase(),
    top: ladder.steps.length,
    points: ladderProgress(records, ladder.steps.length),
    efforts: rungEffort(records, ladder.steps.length),
  };
}

/** A game played on bets' figures, and what to call its manches and hedge. */
export interface BetFigures {
  stats: BetStats;
  stageLabel: string;
  hedgeLabel: string;
}

/** The bet figures of a game played on bets (Luz), null for any other. */
export function betFigures(
  stages: StageSpec | null,
  records: readonly GameStatsRecord[],
): BetFigures | null {
  const bet = stages?.bet;

  if (stages === null || bet === undefined) {
    return null;
  }

  return {
    stats: betStats(records, bet, stages.count ?? 1),
    stageLabel: stages.label,
    hedgeLabel: bet.hedgeLabel,
  };
}

/** The manche figures of a game counted manche by manche. */
export interface TallyFigures {
  averages: TallyAverages | null;
  exits: TallyExitStat[];
  histogram: TallyPointsBar[];
  ladder: LadderFigures | null;
  bet: BetFigures | null;
  /** What a manche is called (« Manche », « Donne »). */
  stageLabel: string;
}

/**
 * Games counted manche by manche (Odin) record no turn at all, so the time
 * tiles would read zero — the manches take their place, plus the breakdowns
 * only several parties can show. Null for every other game.
 */
export function tallyFigures(
  stages: StageSpec | null | undefined,
  scope: GameStatsRecord[],
): TallyFigures | null {
  if (stages?.advance !== "manual") {
    return null;
  }

  return {
    averages: computeTallyAverages(scope),
    exits: computeTallyExits(scope),
    histogram: tallyPointsHistogram(scope, stages.pointsStep ?? 1),
    ladder: ladderFigures(stages, scope),
    bet: betFigures(stages, scope),
    stageLabel: stages.label,
  };
}

/** A game's worst totals, cut by table size where the seat count moves them. */
export interface WorstScoreFigures {
  id: BoardgameId;
  name: string;
  slices: Array<WorstScoreSlice & { note: null }>;
}

/**
 * Games won by scoring little (Papayoo, Odin): the totals nobody wants back,
 * cut by the size of the table wherever the seat count moves the total. Null
 * for every other game — a worst total there is just a game played badly.
 */
export function worstScoreFigures(
  boardgame: Pick<Boardgame, "id" | "name" | "scoring"> | null,
  scope: GameStatsRecord[],
): WorstScoreFigures | null {
  const scoring = boardgame?.scoring ?? null;

  if (boardgame === null || scoring === null || !tracksWorstScores(boardgame)) {
    return null;
  }

  const slices = worstScoreSlices(
    scope,
    winnerDirection(scoring.winCondition),
    { byPlayerCount: scoring.playerCountSensitive === true },
  ).map(slice => ({ ...slice, note: null }));

  return slices.length === 0
    ? null
    : { id: boardgame.id, name: boardgame.name, slices };
}

/**
 * Games whose points are one fixed pile shared out between the players
 * (Papayoo): a party finished at nothing means the rest of the table took the
 * points instead, which is the one thing worth bragging about. Empty for every
 * other game.
 */
export function zeroFinishesOf(
  boardgame: Pick<Boardgame, "scoring"> | null,
  scope: GameStatsRecord[],
): ZeroFinishStat[] {
  return boardgame?.scoring?.totalSum == null ? [] : computeZeroFinishes(scope);
}

/** What a game played in phases costs, over the parties in scope. */
export interface PhaseFigures {
  totals: PhaseTotal[];
  /** An average stage of it, stage by stage — empty until one is closed. */
  stages: StageBreakdown[];
  /** The boardgame's declared phases — the order and the colours come from it. */
  specs: PhaseSpec[];
  stageLabel: string;
}

/**
 * Games played in phases (Terraforming Mars): what each phase costs over the
 * parties in scope, and what an average generation of it is made of. Null for
 * every other game, and while none has been timed.
 */
export function phaseFigures(
  boardgame: Pick<Boardgame, "phases" | "stages"> | null,
  scope: GameStatsRecord[],
): PhaseFigures | null {
  const specs = boardgame?.phases ?? null;

  // Without declared phases there is nothing to file a clock under.
  if (specs === null) {
    return null;
  }

  // The clocks of each party that timed its phases — none timed, none read.
  const parties = scope
    .map(r => r.phaseTimes ?? [])
    .filter(times => times.length > 0);
  const totals = phaseTotals(parties.flat(), specs, parties.length);

  if (totals.length === 0) {
    return null;
  }

  return {
    totals,
    stages: averageStageBreakdowns(parties, specs),
    specs,
    stageLabel: boardgame?.stages?.label ?? DEFAULT_STAGE_LABEL,
  };
}

/**
 * The picked players, to compare against the table on the category charts.
 * Undefined when nobody is picked, so the charts show the table alone.
 */
export function comparePlayersOf(
  presentIds: string[],
  options: Array<{ id: string; name: string }>,
): Array<{ id: PlayerId; name: string }> | undefined {
  return presentIds.length === 0
    ? undefined
    : presentIds.map(id => ({
        id: id as PlayerId,
        name: options.find(o => o.id === id)?.name ?? "?",
      }));
}

/** One player's figures on a game, as the stats list them. */
type GamePlayerStats = GlobalStats["players"][number];

/**
 * The player with the most wins on this game — the first listed on a tie — or
 * null while nobody has won, and on a cooperative game: the table wins it
 * together, so nobody dominates it. Nor does anybody level at the top of a game
 * won by a camp: its members win the same party, so that is its usual state
 * and not a near thing to settle by who is listed first.
 */
export function championOf(
  players: GamePlayerStats[],
  scope: ReadonlyArray<Pick<GameStatsRecord, "cooperative" | "camps">>,
): GamePlayerStats | null {
  if (scope.some(r => r.cooperative)) {
    return null;
  }

  const champion = players.reduce<GamePlayerStats | null>(
    (best, p) => (p.wins > (best?.wins ?? 0) ? p : best),
    null,
  );
  const level = players.filter(p => p.wins === champion?.wins).length > 1;

  return level && scope.some(r => r.camps) ? null : champion;
}
