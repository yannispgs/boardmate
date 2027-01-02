"use client";

import { type FormEvent, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import { TrashIcon } from "@/components/icons";
import { NumberStepper } from "@/components/NumberStepper";
import { dangerIconButtonClass, fieldClass } from "@/components/ui";
import type { TypedMilestone } from "@/lib/game/milestones";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import type { DraftFields } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";

/** Mirrors the database's own limits (`add_drawn_milestone`). */
const MAX_NAME = 60;
const MAX_HINT = 200;
const MAX_POINTS = 99;

/** What the form opens on for a milestone the list does not hold yet. */
export const NEW_MILESTONE: TypedMilestone = { label: "", hint: "", points: 3 };

const FIELDS: DraftFields<TypedMilestone> = {
  label: { label: "Nom", schema: z.string().max(MAX_NAME) },
  hint: { label: "Condition", schema: z.string().max(MAX_HINT) },
  points: { label: "Points", schema: z.number().min(0).max(MAX_POINTS) },
};

/**
 * Types in a milestone read off its card, for the game's list — or puts right
 * one already there.
 */
export function DrawnMilestoneForm({
  form,
  title,
  opensOn,
  saveLabel,
  busy,
  onSave,
  onRemove = null,
  onDone,
}: Readonly<{
  /** Names what is typed here, to keep it on the phone (see `useFormDraft`). */
  form: string;
  title: string;
  opensOn: TypedMilestone;
  saveLabel: string;
  busy: boolean;
  /** Returns what went wrong, or null. */
  onSave: (typed: TypedMilestone) => Promise<string | null>;
  /**
   * Takes it out of the list, and returns what went wrong, or null. Null itself
   * when it is not there yet.
   */
  onRemove?: (() => Promise<string | null>) | null;
  /** Saved, removed, or given up. */
  onDone: () => void;
}>) {
  const [typed, setTyped] = useState(opensOn);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const draft = useFormDraft({
    form,
    fields: FIELDS,
    value: typed,
    onResume: setTyped,
  });

  function close() {
    draft.forget();
    onDone();
  }

  /** Closes the form once the list took the change, or says why it did not. */
  async function settle(change: Promise<string | null>) {
    setError(null);

    const refused = await change;

    if (refused === null) {
      close();
    } else {
      setError(refused);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void settle(onSave(typed));
  }

  return (
    <>
      <form
        onSubmit={submit}
        className="flex flex-col gap-3 rounded-xl border border-black/10 p-3 dark:border-white/10"
      >
        <h3 className="text-sm font-semibold">{title}</h3>

        <DraftNotice draft={draft} />

        <input
          value={typed.label}
          onChange={e => setTyped({ ...typed, label: e.target.value })}
          placeholder="Nom, tel qu'écrit sur la carte"
          aria-label="Nom"
          maxLength={MAX_NAME}
          className={`${fieldClass} bg-transparent`}
        />

        <input
          value={typed.hint}
          onChange={e => setTyped({ ...typed, hint: e.target.value })}
          placeholder="Condition (facultatif)"
          aria-label="Condition"
          maxLength={MAX_HINT}
          className={`${fieldClass} bg-transparent`}
        />

        <div className="flex items-center justify-between gap-3 text-sm">
          <span>Points</span>
          <NumberStepper
            label="Points"
            value={typed.points}
            max={MAX_POINTS}
            onChange={points =>
              setTyped({ ...typed, points: Math.min(points, MAX_POINTS) })
            }
          />
        </div>

        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Points variables&nbsp;? Mets 0&nbsp;: ils se notent quand un joueur le
          remporte.
        </p>

        <ErrorText message={error} />

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy || typed.label.trim() === ""}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
          >
            {saveLabel}
          </button>

          <button
            type="button"
            onClick={close}
            className="rounded-lg border border-black/10 px-4 py-2 text-sm transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
          >
            Annuler
          </button>

          {onRemove === null ? null : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={busy}
              aria-label="Supprimer de la liste"
              className={`${dangerIconButtonClass} ml-auto px-2.5 disabled:opacity-40`}
            >
              <TrashIcon />
            </button>
          )}
        </div>
      </form>

      {confirming && onRemove !== null ? (
        <ConfirmDialog
          message={`Supprimer « ${opensOn.label} » de la liste du jeu ?`}
          confirmLabel="Supprimer"
          onConfirm={() => {
            setConfirming(false);
            void settle(onRemove());
          }}
          onCancel={() => setConfirming(false)}
        />
      ) : null}
    </>
  );
}
