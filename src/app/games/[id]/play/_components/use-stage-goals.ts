"use client";

import { useEffect, useState } from "react";

import type { PopulatedGame, StageScore } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { type StageEntry, stageFlags } from "@/lib/game/stage-tally";
import { forgetDrafts } from "@/lib/hooks/use-form-draft";
import { getGameRepository } from "@/lib/repositories";
import { TurnMovedError } from "@/lib/repositories/errors";
import { stageDraftPrefix } from "@/lib/ui/count-draft";
import type { PlayGame } from "./use-play-game";

export interface StageGoalLog {
  /** Every stage goal scored so far, owned locally so the entry shows at once. */
  scores: StageScore[];
  /** A stage is being written: no second validation until it has landed. */
  busy: boolean;
  /** The manche being played was written down on the turn the table is on. */
  closed: boolean;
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
 * without a round trip. A failed write puts the old numbers back;
 * one refused because the party moved on reads it again as well.
 */
export function useStageGoals(
  game: PopulatedGame,
  play: PlayGame,
): StageGoalLog {
  const repo = getGameRepository();
  const [scores, setScores] = useState<StageScore[]>(() => game.stageScores);
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Any other turn, the one before it taken back included, is one to play.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the turn only resets
  useEffect(() => {
    setClosed(false);
  }, [game.turn]);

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
      // Written: the prompt that sent it is shut, and its draft served.
      forgetDrafts(stageDraftPrefix(game.id, stage));
      setClosed(was => was || stage === game.stage);

      return true;
    } catch (cause) {
      setScores(before);

      if (cause instanceof TurnMovedError) {
        // After the reload, which clears the message on its way in; a reload
        // that failed leaves its own.
        if (await play.reload()) {
          play.setError(cause.message);
        }

        return false;
      }

      reportError(cause, "stage-goals");
      setError("Impossible d'enregistrer les points de la manche.");

      return false;
    } finally {
      setBusy(false);
    }
  }

  return {
    scores,
    busy,
    closed,
    error,
    entered,
    cleared: stage => stageFlags(scores, stage, "cleared"),
    hedged: stage => stageFlags(scores, stage, "hedged"),
    save,
  };
}
