"use client";

import { createPortal } from "react-dom";

import { iconLabelButtonClass } from "@/components/ui";
import { useConfirm } from "@/components/use-confirm";
import type { FormDraft } from "@/lib/hooks/use-form-draft";

/**
 * Says that a form was filled back from what had been typed before, and offers
 * to empty it. Draws nothing when nothing was resumed.
 */
export function DraftNotice({ draft }: Readonly<{ draft: FormDraft }>) {
  const { requestConfirm, confirmDialog } = useConfirm();
  const { resumed } = draft;

  if (resumed === null) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/5 px-3 py-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Saisie reprise</span>

        <button
          type="button"
          onClick={() =>
            requestConfirm({
              message: "Effacer la saisie reprise ?",
              confirmLabel: "Effacer",
              onConfirm: draft.restart,
            })
          }
          className={iconLabelButtonClass}
        >
          Effacer
        </button>
      </div>

      {resumed.lost.length > 0 ? (
        <p className="text-amber-600 dark:text-amber-400">
          Ces champs n&apos;existent plus et n&apos;ont pas été repris :{" "}
          {resumed.lost.join(", ")}.
        </p>
      ) : null}

      {resumed.changed ? (
        <p className="text-amber-600 dark:text-amber-400">
          Ces informations ont changé depuis : vérifie avant d&apos;enregistrer.
        </p>
      ) : null}

      {/* On the body: from inside a sticky bar, the dialog would be painted
          under the tab bar. */}
      {confirmDialog && createPortal(confirmDialog, document.body)}
    </div>
  );
}
