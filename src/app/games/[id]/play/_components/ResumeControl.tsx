"use client";

import { HoldButton } from "@/components/HoldButton";
import { useConfirm } from "@/components/use-confirm";
import type { PopulatedGame } from "@/lib/domain";
import { formatDuration } from "@/lib/game/format-time";
import { namedPlayers } from "./named-players";

/**
 * « Reprendre la partie », for a party stopped too early. Discreet on purpose
 * — the table is counting the points, and this is the way back from a
 * mistake, not a step of the evening: greyed, held for a second, then
 * confirmed by the name of the player whose turn comes back, at the time it
 * had run when the party stopped.
 */
export function ResumeControl({
  game,
  disabled,
  onResume,
}: Readonly<{
  game: PopulatedGame;
  disabled: boolean;
  onResume: () => void;
}>) {
  const { requestConfirm, confirmDialog } = useConfirm();
  const resumer = stoppedTurn(game);

  function held() {
    requestConfirm({
      message: `Reprendre la partie ?\n${resumedTurn(resumer)}`,
      confirmLabel: "Reprendre",
      onConfirm: onResume,
    });
  }

  return (
    <>
      <HoldButton
        onHold={held}
        disabled={disabled}
        className="gap-2 rounded-lg px-3 py-1.5 text-xs text-zinc-400 transition disabled:opacity-60"
      >
        Reprendre la partie
      </HoldButton>
      {confirmDialog}
    </>
  );
}

/**
 * The turn the party stopped on — the one « Reprendre » hands back, as
 * `resume_game` finds it: this lap, this turn number. Null when the stop
 * recorded none (a phase everybody plays at once).
 */
function stoppedTurn(
  game: PopulatedGame,
): { name: string | null; elapsedS: number } | null {
  const turn = game.turns.find(
    t => t.round === game.round && t.turnNo === game.turn,
  );

  if (turn === undefined) {
    return null;
  }

  return {
    name: namedPlayers(game).find(p => p.id === turn.playerId)?.name ?? null,
    elapsedS: turn.durationS,
  };
}

function resumedTurn(
  resumer: { name: string | null; elapsedS: number } | null,
): string {
  if (resumer === null) {
    return "Le jeu repart là où il s'était arrêté.";
  }

  const at = formatDuration(resumer.elapsedS);

  return resumer.name === null
    ? `Le tour en cours repart à ${at}.`
    : `${resumer.name} reprend son tour à ${at}.`;
}
