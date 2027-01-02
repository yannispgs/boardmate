"use client";

import { type ReactNode, useState } from "react";

import { DraftNotice } from "@/components/DraftNotice";
import { Modal } from "@/components/Modal";
import { ModalHeader } from "@/components/ModalHeader";
import { modalCardClass } from "@/components/ui";
import type { PlayerId, ScoreGrid, ScoreSheetItem } from "@/lib/domain";
import { sheetCategories } from "@/lib/game/scoring";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import {
  cellValues,
  draftFields,
  gridCells,
  withCells,
} from "@/lib/ui/count-draft";
import { z } from "@/lib/zod";
import {
  type CategoryRaw,
  CategoryScoreGrid,
  gridRemaining,
  gridValues,
} from "./CategoryScoreGrid";

/**
 * End-of-game category scoresheet in a modal: the double-entry grid
 * ({@link CategoryScoreGrid}) plus the "Total final" gate. The grand total
 * stays hidden until "Total final" to keep the suspense for the reveal.
 *
 * What is typed is kept on the phone under `draftForm` until the sheet is
 * cancelled, or the party ends: handing it in is not the end of it, a tie
 * being recorded only once the tie-break is settled.
 */
export function CategoryScoreEntry({
  draftForm,
  players,
  sheet,
  initial,
  readOnlyKeys,
  grid,
  teamMode = false,
  aside,
  onLockedCell,
  onSubmit,
  onCancel,
  disabled,
  submitBlocked = false,
}: Readonly<{
  draftForm: string;
  players: { id: PlayerId; name: string }[];
  sheet: ScoreSheetItem[];
  /**
   * Cells the game already knows the answer to (the milestones taken during
   * play). They open filled in and stay editable like any other — what was
   * tracked is a head start, not a verdict.
   */
  initial?: CategoryRaw;
  /**
   * The exception to the above: lines counted line by line as the game went on
   * (Wingspan's « Objectifs de manche »), which are shown but not re-typed —
   * they are corrected where they were entered, manche by manche.
   */
  readOnlyKeys?: readonly string[];
  /**
   * Shown under the grid: where the read-only lines are corrected (Wingspan's
   * past manches), so a slip spotted on the sheet is fixed without closing it
   * and losing what was typed.
   */
  aside?: ReactNode;
  /** A read-only cell was tapped: the aside should show where it is fixed. */
  onLockedCell?: () => void;
  /** The sheet laid out as the cards lie, when the game counts it that way. */
  grid?: ScoreGrid;
  /** A party played in teams: the sheet's team reminders show. */
  teamMode?: boolean;
  onSubmit: (values: Record<string, Record<string, number>>) => void;
  onCancel: () => void;
  disabled: boolean;
  /** Greys out the last button alone, the reason shown or still on its way. */
  submitBlocked?: boolean;
}>) {
  const [typed, setTyped] = useState<CategoryRaw>(() => initial ?? {});
  // The read-only lines are never typed here: they follow `initial`, so a
  // manche corrected while the sheet is open shows on it at once.
  const raw = withReadOnly(typed, initial, readOnlyKeys);

  // Cell by cell, and the typeable ones alone.
  const cells = gridCells(players, sheetCategories(sheet), readOnlyKeys);
  const draft = useFormDraft({
    form: draftForm,
    fields: draftFields(
      cells.map(c => [c.name, c.label] as const),
      z.string(),
    ),
    value: cellValues(typed, cells),
    onResume: values => setTyped(current => withCells(current, cells, values)),
  });

  const remaining = gridRemaining(players, sheet, raw, readOnlyKeys);
  const complete = remaining === 0;

  function setCell(playerId: PlayerId, key: string, text: string) {
    setTyped(r => ({
      ...r,
      [playerId]: { ...r[playerId], [key]: text },
    }));
  }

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
      <ModalHeader title="Comptage des points" onClose={cancel} />

      <div className="min-h-0 flex-1 overflow-auto p-3">
        <div className="mb-3 empty:hidden">
          <DraftNotice draft={draft} />
        </div>
        <CategoryScoreGrid
          players={players}
          sheet={sheet}
          raw={raw}
          onCell={setCell}
          disabled={disabled}
          readOnlyKeys={readOnlyKeys}
          onLockedCell={onLockedCell}
          grid={grid}
          teamMode={teamMode}
        />
        {aside ? <div className="mt-4">{aside}</div> : null}
      </div>

      <div className="border-t border-black/10 p-4 dark:border-white/10">
        <button
          type="button"
          disabled={disabled || submitBlocked || !complete}
          onClick={() => onSubmit(gridValues(players, sheet, raw))}
          className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          Total final
        </button>
        {complete ? null : (
          <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Encore {remaining} case{remaining > 1 ? "s" : ""} à remplir
          </p>
        )}
      </div>
    </Modal>
  );
}

function withReadOnly(
  typed: CategoryRaw,
  initial: CategoryRaw | undefined,
  readOnlyKeys: readonly string[] | undefined,
): CategoryRaw {
  if (!initial || !readOnlyKeys?.length) {
    return typed;
  }

  const merged: CategoryRaw = { ...typed };

  for (const [playerId, cells] of Object.entries(initial)) {
    const kept = Object.fromEntries(
      readOnlyKeys.filter(key => key in cells).map(key => [key, cells[key]]),
    );

    merged[playerId] = { ...merged[playerId], ...kept };
  }

  return merged;
}
