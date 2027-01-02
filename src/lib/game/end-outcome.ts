import type { PlayerId, ScoreSheetItem, WinCondition } from "@/lib/domain";
import { pairBreakdown, scorePiles } from "./pair-scoring";
import {
  finalStandings,
  type Ranked,
  rankByTotal,
  rankFinalScores,
  type ScoreDirection,
  scoreCategories,
  winnerDirection,
} from "./scoring";
import {
  placedTeams,
  type RankedTeam,
  rankTeams,
  teamTotals,
  teamWinners,
  wholeTeams,
} from "./team-mode";
import { leadersOf, loneLeader } from "./tie-break";

/** Final scores about to be persisted, with the breakdown when there is one. */
export type FinalScores = Array<{
  playerId: PlayerId;
  score: number;
  breakdown?: Record<string, number>;
}>;

/**
 * How a scored game came out, driving the reveal and then the score sheet.
 * Which sheet it was decides what that layout is: the per-category grid
 * (`values`), the ring of shared piles (`piles`), or neither.
 */
export interface EndOutcome {
  scores: FinalScores;
  ranking: Ranked[];
  /** The per-category values to lay out after the reveal, or null. */
  values: Record<string, Record<string, number>> | null;
  /** The shared piles to lay out after the reveal, or null. */
  piles: Record<string, number> | null;
  /**
   * Who won — **empty while the leaders are level** and the tie is unbroken, so
   * nothing is written and nothing shown until the reveal reaches their place
   * and the table settles it there.
   */
  winners: PlayerId[];
  /**
   * The players the win is between, when that is not simply the whole table:
   * on a laddered game only those who climbed highest can take it, whatever
   * the others' points. Absent means everybody.
   */
  contenders?: PlayerId[];
  /**
   * Each team's total, best first — present only in a party played in teams,
   * where the win goes to the whole best team (see {@link inTeams}).
   */
  teams?: RankedTeam[];
}

/**
 * The places to lay the score sheet out with, once the win is settled: a
 * co-leader who lost the tie-break is 2nd, as on the finished party's own
 * recap. The reveal keeps `ranking`, which climbs to the place they shared.
 */
export function settledRanking(
  outcome: Pick<EndOutcome, "ranking" | "winners">,
  direction: ScoreDirection,
): Ranked[] {
  return finalStandings(
    outcome.ranking.map(r => ({
      playerId: r.playerId,
      score: r.total,
      isWinner: outcome.winners.includes(r.playerId),
    })),
    direction,
  );
}

/** One seat and the team it plays in (null in a classic party). */
export interface SeatTeam {
  playerId: PlayerId;
  team: number | null;
}

/**
 * The teams' totals and who wins in a party played in teams: every member of
 * the best team(s), level teams all winning. Null when a seat has no team — the
 * party is not played in teams. A score not typed yet counts 0.
 */
export function teamResult(
  scores: ReadonlyArray<{ playerId: PlayerId; score: number | null }>,
  seats: readonly SeatTeam[],
  direction: "highest" | "lowest",
): { teams: RankedTeam[]; winners: PlayerId[] } | null {
  if (seats.length === 0 || seats.some(s => s.team === null)) {
    return null;
  }

  const scoreOf = new Map(scores.map(s => [s.playerId, s.score]));
  const totals = teamTotals(
    seats.map(s => ({
      playerId: s.playerId,
      team: s.team as number,
      score: scoreOf.get(s.playerId) ?? null,
    })),
  );

  return {
    teams: rankTeams(totals, direction),
    winners: teamWinners(totals, direction),
  };
}

/**
 * The outcome crowned in teams: `winners` and `teams` set, and no contenders,
 * which only a classic climb has.
 */
function crownedInTeams(
  outcome: EndOutcome,
  winners: PlayerId[],
  teams: RankedTeam[],
): EndOutcome {
  const { contenders: _classicOnly, ...rest } = outcome;

  return { ...rest, winners, teams };
}

/**
 * The same outcome read in teams: the members' scores summed per team, the
 * whole best team crowned — level teams all of them, so there is never a
 * tie-break to ask for — and no contenders, which only a classic climb has.
 * A party with a seat on no team is returned as it was.
 */
export function inTeams(
  outcome: EndOutcome,
  seats: readonly SeatTeam[],
  direction: "highest" | "lowest",
): EndOutcome {
  const result = teamResult(outcome.scores, seats, direction);

  if (result === null) {
    return outcome;
  }

  return crownedInTeams(outcome, result.winners, result.teams);
}

/**
 * Who leads a climb: the player it crowned, else those still level at the top —
 * the contenders on the best points, since climbing as high on worse ones
 * claims nothing. Nobody on an outcome that names no contender.
 */
export function climbLeaders(
  outcome: EndOutcome,
  direction: "highest" | "lowest",
): PlayerId[] {
  if (outcome.winners.length > 0) {
    return outcome.winners;
  }

  const contenders = new Set(outcome.contenders);

  return leadersOf(
    outcome.scores.filter(s => contenders.has(s.playerId)),
    direction,
  );
}

/**
 * A climb (Phase 10) read in teams. The points only separate climbers there,
 * so summing them would rank teams by something the game does not: the win
 * goes to the whole team of whoever the climb crowned — of every climber
 * still level at the top, when it crowned nobody, so a team party never asks
 * for a tie-break. The teams are placed accordingly, the crowned first.
 */
export function climbInTeams(
  outcome: EndOutcome,
  seats: readonly SeatTeam[],
  direction: "highest" | "lowest",
): EndOutcome {
  const result = teamResult(outcome.scores, seats, direction);
  const crowned = climbLeaders(outcome, direction);

  if (result === null || crowned.length === 0) {
    return inTeams(outcome, seats, direction);
  }

  const winners = wholeTeams(crowned, seats);

  return crownedInTeams(outcome, winners, placedTeams(result.teams, winners));
}

/** A category sheet: each player's lines summed into a total, then ranked. */
export function categoryOutcome(
  sheet: ScoreSheetItem[],
  values: Record<string, Record<string, number>>,
  playerIds: PlayerId[],
): EndOutcome {
  const scored = scoreCategories(sheet, values, playerIds);
  const totals = playerIds.map(playerId => ({
    playerId,
    total: scored[playerId].total,
  }));
  const scores = totals.map(({ playerId, total }) => ({
    playerId,
    score: total,
    breakdown: values[playerId] ?? {},
  }));

  return {
    scores,
    ranking: rankByTotal(totals),
    values,
    piles: null,
    // A category sheet is always summed highest-first, so the leader is the
    // player alone on rank 1 — nobody while several share it.
    winners: leaderOrNone(loneLeader(scores, "highest")),
  };
}

/**
 * Pair scoring (Splito): each player's total is the product of the two piles
 * flanking his seat, so the piles entered once around the ring score everyone.
 */
export function pairOutcome(
  seats: PlayerId[],
  piles: Record<string, number>,
): EndOutcome {
  const scored = scorePiles(seats, piles);
  const scores = seats.map(playerId => ({
    playerId,
    score: scored[playerId].total,
    breakdown: pairBreakdown(scored[playerId]),
  }));

  return {
    scores,
    ranking: rankByTotal(
      seats.map(playerId => ({ playerId, total: scored[playerId].total })),
    ),
    values: null,
    piles,
    // The product is always read highest-first, like a category sheet.
    winners: leaderOrNone(loneLeader(scores, "highest")),
  };
}

/**
 * A game scored on a final total: the leader wins, unless the table named
 * someone else by hand (`override`) or several players finished level — the
 * reveal then offers to apply the game's own rules once it gets there.
 */
export function totalOutcome(
  scores: Array<{ playerId: PlayerId; score: number }>,
  winCondition: WinCondition | null,
  override: PlayerId | null,
): EndOutcome {
  const direction =
    winCondition === null ? "highest" : winnerDirection(winCondition);

  return {
    scores,
    ranking: rankFinalScores(scores, direction),
    values: null,
    piles: null,
    winners: leaderOrNone(override ?? loneLeader(scores, direction)),
  };
}

function leaderOrNone(leader: PlayerId | null): PlayerId[] {
  return leader ? [leader] : [];
}
