"use client";

import { useState } from "react";

import type { PopulatedGame, RoundGoal } from "@/lib/domain";
import { stageGoalLabel } from "@/lib/game/stage";
import { changedEntries, correctableGoalStages } from "@/lib/game/stage-tally";
import { countDraftForm } from "@/lib/ui/count-draft";

import { namedPlayers } from "./named-players";
import { PastStageCardList } from "./PastStageCardList";
import { StagePointsPrompt } from "./StagePointsPrompt";
import { goalIntro } from "./stage-intro";
import { useClockHold } from "./use-clock-hold";
import type { StageGoalLog } from "./use-stage-goals";

/**
 * The goal tiles already scored (Wingspan), each one reopened to fix a miscount:
 * the final sheet only reads them back, so a mistake left here would have to be
 * made up in another line of the sheet. The manche just closed is in the list
 * too — the last one is noticed on the final sheet, after it was scored.
 * A manche laid with « Pas d'objectif » paid nobody, and is left out.
 */
export function PastGoalCorrection({
  game,
  goals,
  stageLabel,
  catalogue,
  pointed,
  disabled,
  onHoldClock,
}: Readonly<{
  game: PopulatedGame;
  goals: StageGoalLog;
  /** What the box calls a stage (« Manche »). */
  stageLabel: string;
  /** Every goal tile the game can be set up with, extensions included. */
  catalogue: RoundGoal[];
  /** Taps on the sheet's read-only goal line: unfolds and lights the list. */
  pointed?: number;
  disabled: boolean;
  /** Holds the clock while points are being written down. */
  onHoldClock: (hold: boolean) => void;
}>) {
  const [edited, setEdited] = useState<number | null>(null);
  const players = namedPlayers(game);

  useClockHold(edited !== null, onHoldClock);

  const tileOf = (stage: number) => game.stages[stage - 1];
  const scored = correctableGoalStages(
    goals.scores,
    game.stages,
    game.stage,
    catalogue,
  );

  return (
    <>
      <PastStageCardList
        closed={scored}
        stageLabel={stageLabel}
        players={players}
        disabled={disabled}
        pointed={pointed}
        onEdit={setEdited}
      />

      {edited === null ? null : (
        <StagePointsPrompt
          draftForm={countDraftForm(game.id, `stage.${edited}.fix`)}
          stage={edited}
          stageLabel={stageLabel}
          intro={goalIntro(stageGoalLabel(tileOf(edited), catalogue))}
          players={players}
          initial={goals.entered(edited)}
          disabled={disabled}
          confirmLabel="Enregistrer"
          onConfirm={points => {
            const changed = changedEntries(points, goals.entered(edited));

            setEdited(null);
            if (changed.length > 0) {
              void goals.save(edited, changed);
            }
          }}
          onCancel={() => setEdited(null)}
        />
      )}
    </>
  );
}
