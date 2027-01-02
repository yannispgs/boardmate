"use client";

import { useState } from "react";

import { DraftNotice } from "@/components/DraftNotice";
import { Modal } from "@/components/Modal";
import { ModalHeader } from "@/components/ModalHeader";
import { modalCardClass } from "@/components/ui";
import { pilesFor, pilesRemaining } from "@/lib/game/pair-scoring";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import {
  draftFields,
  pileFields,
  pilesFromValues,
  pileValues,
} from "@/lib/ui/count-draft";
import { z } from "@/lib/zod";
import { PairScoreCircle, type Seat } from "./PairScoreCircle";

/**
 * End-of-game pair scoresheet in a modal: the table drawn as a circle
 * ({@link PairScoreCircle}) plus the "Total final" gate. Every pile has to be
 * counted before the totals are worth anything — one missing pile zeroes two
 * players — so the gate waits for the whole ring.
 *
 * The piles are kept on the phone under `draftForm`, like the category sheet's
 * cells.
 */
export function PairScoreEntry({
  draftForm,
  seats,
  onSubmit,
  onCancel,
  disabled,
  submitBlocked = false,
}: Readonly<{
  draftForm: string;
  seats: Seat[];
  onSubmit: (piles: Record<string, number>) => void;
  onCancel: () => void;
  disabled: boolean;
  /** Greys out the last button alone, the reason shown or still on its way. */
  submitBlocked?: boolean;
}>) {
  const [piles, setPiles] = useState<Record<string, number>>({});

  const ids = seats.map(s => s.id);
  const remaining = pilesRemaining(ids, piles);
  const kept = pileFields(pilesFor(ids), seats);
  const draft = useFormDraft({
    form: draftForm,
    fields: draftFields(
      kept.map(f => [f.name, f.label] as const),
      z.number(),
    ),
    value: pileValues(piles, kept),
    onResume: values => setPiles(pilesFromValues(values, kept)),
  });

  function cancel() {
    draft.forget();
    onCancel();
  }

  return (
    <Modal
      onClose={cancel}
      dismissable={false}
      label="Comptage des points"
      className={`${modalCardClass} max-w-md`}
    >
      <ModalHeader
        title="Comptage des points"
        hint="Chaque tas est partagé par deux voisins ; le score d'un joueur est le produit de ses deux tas."
        onClose={cancel}
      />

      <div className="min-h-0 flex-1 overflow-auto p-4">
        <div className="mb-3 empty:hidden">
          <DraftNotice draft={draft} />
        </div>

        <PairScoreCircle
          seats={seats}
          piles={piles}
          onPile={(key, value) => setPiles(p => ({ ...p, [key]: value }))}
          disabled={disabled}
        />
      </div>

      <div className="border-t border-black/10 p-4 dark:border-white/10">
        <button
          type="button"
          disabled={disabled || submitBlocked || remaining > 0}
          onClick={() => onSubmit(piles)}
          className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          Total final
        </button>

        {remaining === 0 ? null : (
          <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Encore {remaining} tas à compter
          </p>
        )}
      </div>
    </Modal>
  );
}
