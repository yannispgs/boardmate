/**
 * The running tally of a game counted stage by stage (Odin's manches).
 *
 * Such a game has no calendar and no generations: the table closes a manche
 * whenever the cards say so, writes down what each player took, and starts
 * another. The points entered that way are the game's whole score — there is
 * nothing else to count at the end — so the standings are simply the manches
 * summed, and the game stops as soon as one of those sums reaches the target.
 */

import type { GameStage, PlayerId, RoundGoal, StageScore } from "@/lib/domain";

import { type Ranked, rankFinalScores, type ScoreDirection } from "./scoring";
import { stageGoalTotals, stageScores } from "./stage";

/** One player's line in the standings, as of a given manche. */
export interface Standing extends Ranked {
  /** What that manche cost them, `null` when they have no line for it yet. */
  points: number | null;
}

/**
 * What one player's entry is worth. Kept apart from `StageScore` because the
 * form hands its numbers over before anything has been written down.
 */
export interface StageEntry {
  playerId: PlayerId;
  points: number;
  /** Whether the player cleared their rung that manche — on a laddered game only. */
  cleared?: boolean;
  /** Whether the player hedged their bet that manche — on a game played on bets only. */
  hedged?: boolean;
}

/**
 * Why a manche's entry can't be validated yet, or `null` when it can.
 *
 * Exactly one player goes out, and everybody else is left holding something:
 * one zero, and no other player below one. `maxPoints` caps the other end when
 * the rules do (Odin: 9, the whole hand). All three are checked because all
 * three are ways of mis-hearing the table, and a wrong total here is carried to
 * the end of the game.
 */
export function stageEntryError(
  entries: readonly StageEntry[],
  maxPoints: number | null,
): string | null {
  if (entries.length === 0) {
    return null;
  }

  const zeroes = entries.filter(e => e.points === 0).length;

  if (zeroes !== 1) {
    return "Un seul joueur doit finir à 0 point.";
  }

  if (entries.some(e => e.points < 0)) {
    return "Les points d'une manche ne peuvent pas être négatifs.";
  }

  if (maxPoints !== null && entries.some(e => e.points > maxPoints)) {
    return `Une manche ne peut pas rapporter plus de ${maxPoints} points.`;
  }

  return null;
}

/** A manche already written down and left behind, with what it cost everyone. */
export interface ClosedStage {
  stage: number;
  /** What each player took that manche, by player id. */
  points: Record<string, number>;
}

/**
 * The manches that are done with, oldest first — everything before the one
 * being played. They are what the table reopens to fix a miscount noticed three
 * manches later, so they carry their own numbers rather than a stage number the
 * caller would have to go and look up.
 */
export function closedStages(
  scores: readonly StageScore[],
  currentStage: number,
): ClosedStage[] {
  const byStage = new Map<number, Record<string, number>>();

  for (const score of scores) {
    if (score.stage >= currentStage) {
      continue;
    }

    const points = byStage.get(score.stage) ?? {};

    points[score.playerId] = score.points;
    byStage.set(score.stage, points);
  }

  return [...byStage.entries()]
    .sort(([a], [b]) => a - b)
    .map(([stage, points]) => ({ stage, points }));
}

/**
 * The goal tiles a table can reopen during play (Wingspan): every manche scored
 * so far, the one being played included — its tile is scored on its last turn,
 * and the slip is often noticed on the final sheet. A manche laid with « Pas
 * d'objectif » paid nobody, so there is nothing on it to correct.
 */
export function correctableGoalStages(
  scores: readonly StageScore[],
  stages: readonly GameStage[],
  currentStage: number,
  catalogue: readonly RoundGoal[],
): ClosedStage[] {
  return closedStages(scores, currentStage + 1).filter(closed =>
    stageScores(stages[closed.stage - 1], catalogue),
  );
}

/**
 * The entries a correction actually changes. Writing back only those keeps a
 * second phone, still holding the numbers it loaded, from putting back a value
 * another phone has just corrected for somebody else.
 */
export function changedEntries(
  entries: readonly StageEntry[],
  before: Readonly<Record<string, number>>,
): StageEntry[] {
  return entries.filter(entry => before[entry.playerId] !== entry.points);
}

/**
 * The standings as of a given manche: everyone's total up to and including it,
 * ranked the way the game reads them, with what that manche cost each player.
 *
 * Players with no line for that manche keep `points: null` rather than a zero
 * they never scored — a zero means « went out », which is the opposite.
 */
export function stageStandings(
  playerIds: readonly PlayerId[],
  scores: readonly StageScore[],
  upToStage: number,
  direction: ScoreDirection,
): Standing[] {
  const upTo = scores.filter(s => s.stage <= upToStage);
  const totals = stageGoalTotals(upTo);
  const ofStage = new Map(
    scores.filter(s => s.stage === upToStage).map(s => [s.playerId, s.points]),
  );

  return rankFinalScores(
    playerIds.map(playerId => ({ playerId, score: totals[playerId] ?? 0 })),
    direction,
  ).map(ranked => ({
    ...ranked,
    points: ofStage.get(ranked.playerId) ?? null,
  }));
}

/**
 * Whether the game stops here: someone has reached the target. The check runs
 * on the totals, never on a single manche — the target is what a player has
 * accumulated, and the manche that takes them past it is still played out.
 */
export function stopReached(
  standings: readonly Standing[],
  target: number,
): boolean {
  return standings.some(s => s.total >= target);
}

/**
 * The final scores of such a game, ready to be recorded: every player's manches
 * summed. Nothing is asked at the end because nothing is left to count.
 */
export function stageFinalScores(
  playerIds: readonly PlayerId[],
  scores: readonly StageScore[],
): Array<{ playerId: PlayerId; score: number }> {
  const totals = stageGoalTotals(scores);

  return playerIds.map(playerId => ({
    playerId,
    score: totals[playerId] ?? 0,
  }));
}

/**
 * What each player scored on the last manche written down, by player id — the
 * figure a `lastStage` tie-break ranks on (Luz). Empty with no manche.
 */
export function lastStagePoints(
  scores: readonly StageScore[],
): Record<string, number> {
  const last = Math.max(0, ...scores.map(s => s.stage));

  return Object.fromEntries(
    scores.filter(s => s.stage === last).map(s => [s.playerId, s.points]),
  );
}

/**
 * Who carried a flag on one manche, by player id — the phase ticked (Phase
 * 10), the safety token taken (Luz): what a reopened manche starts from.
 */
export function stageFlags(
  scores: readonly StageScore[],
  stage: number,
  flag: "cleared" | "hedged",
): Record<string, boolean> {
  return Object.fromEntries(
    scores
      .filter(s => s.stage === stage)
      .map(s => [s.playerId, s[flag] === true]),
  );
}
