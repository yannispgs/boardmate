"use client";

import { type FormEvent, useState } from "react";

import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import { NumberStepper } from "@/components/NumberStepper";
import { fieldClass } from "@/components/ui";
import type { BoardgameId } from "@/lib/domain";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import type { DraftFields } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";

import type { TypedMilestone } from "./use-milestone-draw";

/** Mirrors the database's own limits (`add_drawn_milestone`). */
const MAX_NAME = 60;
const MAX_HINT = 200;
const MAX_POINTS = 99;

const EMPTY: TypedMilestone = { label: "", hint: "", points: 3 };

const FIELDS: DraftFields<TypedMilestone> = {
  label: { label: "Nom", schema: z.string().max(MAX_NAME) },
  hint: { label: "Condition", schema: z.string().max(MAX_HINT) },
  points: { label: "Points", schema: z.number().min(0).max(MAX_POINTS) },
};

/** Types in a milestone read off its card, for the game's list. */
export function DrawnMilestoneForm({
  boardgameId,
  busy,
  onAdd,
  onDone,
}: Readonly<{
  boardgameId: BoardgameId;
  busy: boolean;
  /** Returns what went wrong, or null. */
  onAdd: (typed: TypedMilestone) => Promise<string | null>;
  /** Added, or given up. */
  onDone: () => void;
}>) {
  const [typed, setTyped] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const draft = useFormDraft({
    form: `milestone.${boardgameId}`,
    fields: FIELDS,
    value: typed,
    onResume: setTyped,
  });

  function close() {
    draft.forget();
    onDone();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const refused = await onAdd(typed);

    if (refused === null) {
      close();
    } else {
      setError(refused);
    }
  }

  return (
    <form
      onSubmit={event => void submit(event)}
      className="flex flex-col gap-3 rounded-xl border border-black/10 p-3 dark:border-white/10"
    >
      <h3 className="text-sm font-semibold">À ajouter à la liste</h3>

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
          Ajouter
        </button>

        <button
          type="button"
          onClick={close}
          className="rounded-lg border border-black/10 px-4 py-2 text-sm transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
