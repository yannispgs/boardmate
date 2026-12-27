"use client";

import { useState } from "react";

import type { PopulatedGame, StageScore } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { type StageEntry, stageFlags } from "@/lib/game/stage-tally";
import { getGameRepository } from "@/lib/repositories";

export interface StageGoalLog {
  /** Every stage goal scored so far, owned locally so the entry shows at once. */
  scores: StageScore[];
  /** A stage is being written: no second validation until it has landed. */
  busy: boolean;
  /** Why the last entry didn't take, `null` when everything went through. */
  error: string | null;
  /** What was already entered for one stage, by player — the form's prefill. */
  entered: (stage: number) => Record<string, number>;
  /** Who cleared their rung on one stage, by player — a laddered game's prefill. */
  cleared: (stage: number) => Record<string, boolean>;
  /** Who hedged their bet on one stage, by player — a game played on bets' prefill. */
  hedged: (stage: number) => Record<string, boolean>;
  /**
   * Records what each player scored on one stage's goal. Returns whether it
   * took.
   */
  save: (stage: number, points: StageEntry[]) => Promise<boolean>;
}

/**
 * The end-of-manche goals, entered as each manche closes (Wingspan). They are
 * kept here rather than re-read from the game, so correcting a total shows
 * immediately and the final sheet's derived « Objectifs de manche » line follows
 * without a round trip. A refused write puts the old numbers back.
 */
export function useStageGoals(game: PopulatedGame): StageGoalLog {
  const repo = getGameRepository();
  const [scores, setScores] = useState<StageScore[]>(() => game.stageScores);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function entered(stage: number): Record<string, number> {
    return Object.fromEntries(
      scores.filter(s => s.stage === stage).map(s => [s.playerId, s.points]),
    );
  }

  async function save(stage: number, points: StageEntry[]) {
    const before = scores;

    // Re-entering a player's manche replaces it — the same player never holds
    // two rows — and leaves alone whoever the entry doesn't name: a correction
    // only sends the players it changes.
    const named = new Set(points.map(entry => entry.playerId));

    setScores([
      ...scores.filter(s => s.stage !== stage || !named.has(s.playerId)),
      ...points.map(entry => ({ ...entry, stage })),
    ]);
    setError(null);
    setBusy(true);

    try {
      await repo.setStageScores(game.id, stage, points);

      return true;
    } catch (cause) {
      reportError(cause, "stage-goals");
      setScores(before);
      setError("Impossible d'enregistrer les points de la manche.");

      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    scores,
    busy,
    error,
    entered,
    cleared: stage => stageFlags(scores, stage, "cleared"),
    hedged: stage => stageFlags(scores, stage, "hedged"),
    save,
  };
}
