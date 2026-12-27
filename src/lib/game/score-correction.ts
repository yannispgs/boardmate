/**
 * Correcting the scores of a party already in the books.
 *
 * The entry itself is the one « Ajouter une partie terminée » uses — totals, a
 * category grid or shared piles — opened on what was recorded instead of on
 * blanks. What lives here is what that form never had to know: how the recorded
 * scores are laid back into it, how the manches a game counted as it went are
 * reopened, and whether the tie-break once settled still describes the
 * corrected party — or, still level on corrected lines, has to be settled
 * again.
 *
 * Pure: no vendor types, no React, unit-tested.
 */

import type {
  Boardgame,
  PlayerId,
  ScoringSpec,
  StageScore,
  TieBreakRecord,
  TieBreakRule,
} from "@/lib/domain";
import {
  climbInTeams,
  type EndOutcome,
  type SeatTeam,
  teamResult,
} from "./end-outcome";
import { pilesFromBreakdowns, readPairBreakdown } from "./pair-scoring";
import { derivedKeys, scoreDirectionOf } from "./scoring";
import {
  type ClosedStage,
  closedStages,
  type StageEntry,
  stageFinalScores,
} from "./stage-tally";
import { type RankedTeam, wholeTeams } from "./team-mode";
import {
  leadersOf,
  resolveTieBreak,
  type TieBreakContext,
  tieBreakRecord,
} from "./tie-break";

/**
 * Whether a finished party's scores can be corrected at all: every scored game
 * can. A game with no score only has a winner, which is not a score to correct.
 */
export function scoresCorrectable(
  boardgame: Pick<Boardgame, "scoring">,
): boolean {
  return boardgame.scoring !== null;
}

/**
 * Whether the corrected totals are read off the manches instead of typed: a
 * game counted manche by manche (Odin), whose manches were recorded. Its total
 * is nothing but their sum, so a total typed on its own would stop agreeing
 * with the manches it is supposed to add up. A party added after the fact kept
 * no manche, and is corrected from its totals like any other.
 */
export function correctsByStage(
  boardgame: Pick<Boardgame, "stages">,
  scores: readonly StageScore[],
): boolean {
  return boardgame.stages?.advance === "manual" && scores.length > 0;
}

/**
 * The sheet lines summed from the manches rather than typed (Wingspan's
 * « Objectifs de manche »), when the party recorded its manches — they are
 * then shown read-only, and corrected by reopening the manche itself. Empty
 * when nothing was recorded manche by manche: the line is then typed like the
 * others, as it was when the party was added.
 */
export function stageDerivedKeys(
  scoring: ScoringSpec,
  scores: readonly StageScore[],
): string[] {
  if (scores.length === 0 || scoring.entry !== "categories" || !scoring.sheet) {
    return [];
  }

  return derivedKeys(scoring.sheet, "stageGoals");
}

/** Every manche written down, oldest first, with what it cost each player. */
export function recordedStages(scores: readonly StageScore[]): ClosedStage[] {
  return closedStages(scores, Number.POSITIVE_INFINITY);
}

/** The manches with one of them replaced by what was entered again. */
export function withStageEntry(
  scores: readonly StageScore[],
  stage: number,
  entries: readonly StageEntry[],
): StageScore[] {
  return [
    ...scores.filter(s => s.stage !== stage),
    ...entries.map(e => ({
      stage,
      playerId: e.playerId,
      points: e.points,
      ...(e.cleared === undefined ? {} : { cleared: e.cleared }),
      ...(e.hedged === undefined ? {} : { hedged: e.hedged }),
    })),
  ];
}

/**
 * The manches whose points — or whose ticked phases on a laddered game, whose
 * safety token on a game played on bets — differ from what was recorded:
 * those to write.
 */
export function changedStages(
  before: readonly StageScore[],
  after: readonly StageScore[],
): number[] {
  const line = (s: StageScore) =>
    `${s.points}|${s.cleared === true}|${s.hedged === true}`;
  const recorded = new Map(
    before.map(s => [`${s.stage}:${s.playerId}`, line(s)]),
  );
  const changed = new Set<number>();

  for (const score of after) {
    if (recorded.get(`${score.stage}:${score.playerId}`) !== line(score)) {
      changed.add(score.stage);
    }
  }

  return [...changed].sort((a, b) => a - b);
}

/** Every player's manches summed, as the totals the entry reads. */
export function stageTotals(
  playerIds: readonly PlayerId[],
  scores: readonly StageScore[],
): Record<string, string> {
  return Object.fromEntries(
    stageFinalScores(playerIds, scores).map(s => [s.playerId, String(s.score)]),
  );
}

/** One recorded seat, as the correction reads it back. */
export interface RecordedSeat {
  playerId: PlayerId;
  score: number | null;
  scoreBreakdown: Record<string, number> | null;
}

/** The correction form's starting state: what was recorded, typed back in. */
export interface CorrectionSeed {
  /** The detail when the party kept it for every player, the totals if not. */
  entryMode: "total" | "detail";
  totals: Record<string, string>;
  catRaw: Record<string, Record<string, string>>;
  piles: Record<string, number>;
}

/**
 * Lays the recorded scores back into the entry, seats in seat order. The
 * detail is offered only when every player has one: a party added from its
 * totals alone has no grid to reopen, and a half-filled one would read its
 * gaps as zeros.
 */
export function correctionSeed(
  scoring: ScoringSpec,
  seats: readonly RecordedSeat[],
): CorrectionSeed {
  const totals = Object.fromEntries(
    seats.map(s => [s.playerId, s.score === null ? "" : String(s.score)]),
  );

  if (
    scoring.entry === "pairs" &&
    seats.every(s => readPairBreakdown(s.scoreBreakdown) !== null)
  ) {
    return {
      entryMode: "detail",
      totals,
      catRaw: {},
      piles: pilesFromBreakdowns(seats.map(s => s.scoreBreakdown)),
    };
  }

  if (
    scoring.entry === "categories" &&
    seats.every(s => s.scoreBreakdown !== null)
  ) {
    return {
      entryMode: "detail",
      totals,
      catRaw: Object.fromEntries(
        seats.map(s => [
          s.playerId,
          Object.fromEntries(
            // Every seat has one: checked just above.
            Object.entries(s.scoreBreakdown as Record<string, number>).map(
              ([key, value]) => [key, String(value)],
            ),
          ),
        ]),
      ),
      piles: {},
    };
  }

  return { entryMode: "total", totals, catRaw: {}, piles: {} };
}

/**
 * The tie-break once settled, if it still describes the corrected party — or
 * null. It tells how a group level on the best score was separated; it stays
 * true only while that same group is still level on that same score and the
 * same players are still crowned. Any other correction makes it a story about
 * a party that no longer exists. `after` holds the players the win is between:
 * everyone on a sheet, the contenders alone on a climb.
 */
export function keptTieBreak(
  record: TieBreakRecord | null,
  scoring: ScoringSpec,
  before: Readonly<Record<string, number | null>>,
  after: Readonly<Record<string, number>>,
  winnersBefore: readonly PlayerId[],
  winnersAfter: readonly PlayerId[],
): TieBreakRecord | null {
  if (record === null) {
    return null;
  }

  const sameWinners =
    winnersBefore.length === winnersAfter.length &&
    winnersBefore.every(id => winnersAfter.includes(id));
  const sameTied = record.tied.every(id => before[id] === after[id]);
  const top = topGroup(after, scoreDirectionOf(scoring));
  const sameGroup =
    top.length === record.tied.length &&
    top.every(id => record.tied.includes(id));

  return sameWinners && sameTied && sameGroup ? record : null;
}

/**
 * The tie-break settled again on the corrected sheet, when the app can do it on
 * its own — or null, and {@link keptTieBreak} with the table's pick decide as
 * before.
 *
 * A correction can leave the totals level and still change what separated
 * them: two lines of a player's sheet swapped, and the line a `category` rule
 * reads (Darwin's Théories) now favours the other. So when the same players
 * are still level on the best score and a rule reads figures the app holds — a
 * sheet line, the last manche — the rules run again on the corrected figures.
 * Values the table entered at the end are not asked twice: they are read back
 * from the steps the record kept.
 *
 * Null — the old behaviour — whenever that is not enough to conclude: no rule
 * reading the app's figures, a different group in the lead, a record whose
 * steps the table overrode by hand, or a rule now needing a value nobody gave.
 */
export function resettledTieBreak(
  record: TieBreakRecord | null,
  scoring: ScoringSpec,
  after: Readonly<Record<string, number>>,
  figures: Pick<TieBreakContext, "breakdowns" | "lastStage">,
): { winners: PlayerId[]; record: TieBreakRecord } | null {
  const rules = scoring.tieBreak ?? [];
  const readsFigures = rules.some(
    r => r.source === "category" || r.source === "lastStage",
  );

  // No steps: no rule ran, or the table crowned somebody else by hand — a
  // choice the figures have no say over.
  if (record === null || record.steps.length === 0 || !readsFigures) {
    return null;
  }

  const direction = scoreDirectionOf(scoring);
  const top = topGroup(after, direction);
  const sameGroup =
    top.length === record.tied.length &&
    top.every(id => record.tied.includes(id));

  if (!sameGroup) {
    return null;
  }

  const turn = turnHolder(record, rules);
  const result = resolveTieBreak(
    record.tied.map(playerId => ({ playerId, score: after[playerId] })),
    direction,
    rules,
    {
      ...figures,
      currentPlayerId: turn.holder,
      answers: Object.fromEntries(record.steps.map(s => [s.key, s.values])),
    },
  );
  const settled = tieBreakRecord(result);
  // Reaching a turn rule the record never ran: who held the turn then is
  // nowhere to be read back.
  const turnUnknown =
    turn.unknownKey !== null &&
    result.steps.some(s => s.key === turn.unknownKey);

  // A lone « tied » player (a record that never held a tie) has nothing to
  // separate.
  if (result.pending !== null || settled === null || turnUnknown) {
    return null;
  }

  return { winners: result.winners, record: settled };
}

/**
 * Who held the turn when the game ended, as the record kept it: the player its
 * `currentTurn` step valued 1. That step is the faithful source — it is what
 * the end flow ranked on, whatever the game's turn pointer says since. Null
 * when the holder was none of the tied players (all valued 0), which replays
 * the same way. `unknownKey` names a turn rule the record has no step for.
 */
function turnHolder(
  record: TieBreakRecord,
  rules: readonly TieBreakRule[],
): { holder: PlayerId | null; unknownKey: string | null } {
  const rule = rules.find(r => r.source === "currentTurn");

  if (rule === undefined) {
    return { holder: null, unknownKey: null };
  }

  const step = record.steps.find(s => s.key === rule.key);

  if (step === undefined) {
    return { holder: null, unknownKey: rule.key };
  }

  const holder = Object.keys(step.values).find(id => step.values[id] === 1);

  return { holder: (holder as PlayerId | undefined) ?? null, unknownKey: null };
}

/** The players sharing the best score, whichever end the game calls best. */
function topGroup(
  scores: Readonly<Record<string, number>>,
  direction: "highest" | "lowest",
): PlayerId[] {
  return leadersOf(
    Object.keys(scores).map(id => ({
      playerId: id as PlayerId,
      score: scores[id],
    })),
    direction,
  );
}

/**
 * Who is crowned before anybody touches the choice: the one leader when the
 * corrected sheet names one, else whoever was crowned before and is still among
 * the leaders — a correction that leaves the level group alone leaves the table's
 * old decision standing rather than asking for it again.
 */
export function correctedWinners(
  asked: boolean,
  preselected: readonly PlayerId[],
  previous: readonly PlayerId[],
  candidates: readonly PlayerId[],
): PlayerId[] {
  if (!asked) {
    return [...preselected];
  }

  return previous.filter(id => candidates.includes(id));
}

/**
 * The teams of a corrected party, ranked the way its end ranked them: on a
 * climb (Phase 10, `climb` set) the crowned climbers' teams first, as
 * {@link climbInTeams} placed them when the party ended; otherwise on the
 * members' summed points. Null when a seat has no team.
 */
export function correctedTeamRanking(
  scores: ReadonlyArray<{ playerId: PlayerId; score: number | null }>,
  seats: readonly SeatTeam[],
  direction: "highest" | "lowest",
  climb: EndOutcome | null,
): RankedTeam[] | null {
  if (climb === null) {
    return teamResult(scores, seats, direction)?.teams ?? null;
  }

  return climbInTeams(climb, seats, direction).teams ?? null;
}

/**
 * {@link correctedWinners} for a party played in teams, team for player. One
 * team alone on top of the corrected sheet is crowned, as a lone leader is,
 * whoever the table had picked before. Level teams are asked about: the teams
 * crowned before and still level stay crowned — and when none of them is, every
 * level team wins, the team mode's own rule for a tie, until the table picks.
 */
export function correctedTeamWinners(
  teams: readonly RankedTeam[],
  previous: readonly PlayerId[],
): { asked: boolean; candidates: RankedTeam[]; preselected: PlayerId[] } {
  const candidates = teams.filter(t => t.rank === 1);
  const all = candidates.flatMap(t => t.members);

  if (candidates.length <= 1) {
    return { asked: false, candidates, preselected: all };
  }

  const seats = candidates.flatMap(t =>
    t.members.map(playerId => ({ playerId, team: t.team })),
  );
  const kept = wholeTeams(
    previous.filter(id => all.includes(id)),
    seats,
  );

  return {
    asked: true,
    candidates,
    preselected: kept.length > 0 ? kept : all,
  };
}
