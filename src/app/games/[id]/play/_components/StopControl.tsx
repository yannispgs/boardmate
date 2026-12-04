"use client";

import { useConfirm } from "@/components/use-confirm";
import { formatDuration } from "@/lib/game/format-time";
import type { StopOffer } from "@/lib/game/stop-offer";

/**
 * « Terminer la partie »: the party stops here, and the points are counted
 * after. Stopping first is what the table does at a real table — nobody adds
 * up the cards of a party still being played.
 *
 * On a game that may stop at any moment (Catan), nothing tells the app the
 * turn in progress is the last one, so the table is asked first, by the name
 * of whoever is up: that turn is recorded as it stands and nobody plays after.
 */
export function StopControl({
  offer,
  upName,
  elapsedS,
  disabled,
  onStop,
}: Readonly<{
  offer: StopOffer;
  /** Who is up, or null for a round everybody plays at once. */
  upName: string | null;
  /** How long the turn in progress has run. */
  elapsedS: number;
  disabled: boolean;
  onStop: () => void;
}>) {
  const { requestConfirm, confirmDialog } = useConfirm();

  if (offer === "hidden") {
    return null;
  }

  function press() {
    if (offer === "plain") {
      onStop();

      return;
    }

    const turn =
      upName === null
        ? `Le tour en cours s'arrête à ${formatDuration(elapsedS)}.`
        : `Le tour de ${upName} s'arrête à ${formatDuration(elapsedS)} et compte comme son dernier.`;

    requestConfirm({
      message: `Terminer la partie maintenant ?\n${turn}`,
      confirmLabel: "Terminer",
      onConfirm: onStop,
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={press}
        disabled={disabled}
        className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-black transition hover:bg-amber-300 disabled:opacity-60"
      >
        Terminer la partie
      </button>
      {confirmDialog}
    </>
  );
}
