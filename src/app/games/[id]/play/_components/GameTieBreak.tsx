"use client";

import type { PopulatedGame, StageScore } from "@/lib/domain";
import { scoreDirectionOf } from "@/lib/game/scoring";
import { lastStagePoints } from "@/lib/game/stage-tally";
import { namedPlayers } from "./named-players";
import { TieBreakPrompt } from "./TieBreakPrompt";
import type { EndFlowState } from "./use-end-flow";

/**
 * The prompt that separates leaders who came out level, fed from the game and
 * the outcome the end flow is holding. It opens in two different places — over
 * the reveal for the games the app ranks, over the score form for the ones the
 * table typed the totals of — and asks exactly the same questions in both, so
 * it is described once here.
 */
export function GameTieBreak({
  game,
  flow,
  stageScores,
  disabled,
}: Readonly<{
  game: PopulatedGame;
  flow: EndFlowState;
  /** The manches as the board holds them — the last one may not be reloaded. */
  stageScores: StageScore[];
  disabled: boolean;
}>) {
  const outcome = flow.outcome;

  if (!flow.tieOpen || outcome === null) {
    return null;
  }

  const scoring = game.boardgame.scoring;

  return (
    <TieBreakPrompt
      players={namedPlayers(game)}
      // Only the contenders can take it: on a laddered game, a lower total
      // on a lower phase is no claim to the win.
      scores={Object.fromEntries(
        outcome.scores
          .filter(
            s =>
              outcome.contenders === undefined ||
              outcome.contenders.includes(s.playerId),
          )
          .map(s => [s.playerId, s.score]),
      )}
      direction={scoreDirectionOf(scoring)}
      // The boardgame's own secondary rules; none means the only way out is a
      // shared victory.
      rules={scoring?.tieBreak ?? []}
      currentPlayerId={game.currentPlayerId}
      lastStage={lastStagePoints(stageScores)}
      // The sheet the table has just filled in, line by line — what a
      // `category` rule ranks on. None on a game totalled by hand.
      breakdowns={outcome.values ?? undefined}
      onConfirm={flow.settleTie}
      onCancel={() => flow.setTieOpen(false)}
      disabled={disabled}
    />
  );
}
