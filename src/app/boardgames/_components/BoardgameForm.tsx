"use client";

import { type FormEvent, useReducer, useState } from "react";
import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import type { Boardgame, BoardgameId, NewBoardgame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import {
  type BoardgameFormState,
  boardgameInputOf,
  formStateOf,
  keptLogoOf,
  savedLines,
  submitError,
} from "@/lib/game/boardgame-form";
import {
  BOARDGAME_DRAFT_FIELDS,
  boardgameDraftOf,
  formOfDraft,
} from "@/lib/game/boardgame-form-draft";
import { useCategoryUsage } from "@/lib/hooks/use-category-usage";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { DescriptionFields } from "./DescriptionFields";
import { DiceFieldset } from "./DiceFieldset";
import { LogoField } from "./LogoField";
import { PlayOptionsFields } from "./PlayOptionsFields";
import { ScoringFieldset } from "./ScoringFieldset";
import { TurnsFieldset } from "./TurnsFieldset";
import { useLogoField } from "./use-logo-field";

/** Every change to the form is a few fields replaced, the rest kept. */
function withChanges(
  form: BoardgameFormState,
  changes: Partial<BoardgameFormState>,
): BoardgameFormState {
  return { ...form, ...changes };
}

/**
 * The add / edit boardgame form. Descriptive fields first (name, players,
 * duration, tags, logo), the scoring block last. `initial` null = creation.
 * `onSubmit` receives the built input and the id being edited (or null).
 *
 * Each section draws its own fields from the one form state; building the
 * boardgame out of it and checking it live in `@/lib/game/boardgame-form`.
 */
export function BoardgameForm({
  initial,
  onSubmit,
  onCancel,
  uploadLogo,
  saved = false,
}: Readonly<{
  initial: Boardgame | null;
  onSubmit: (
    input: NewBoardgame,
    editingId: BoardgameId | null,
  ) => Promise<void>;
  onCancel: () => void;
  uploadLogo: (file: File) => Promise<string>;
  /** When true, shows a transient "Enregistré" next to the submit button. */
  saved?: boolean;
}>) {
  const editing = initial !== null;
  const [form, update] = useReducer(withChanges, initial, formStateOf);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const logo = useLogoField(initial?.logoUrl ?? null, uploadLogo, setFormError);
  // What each category key already carries in recorded games, so dropping a
  // line from the sheet can say what it would bury.
  const categoryUsage = useCategoryUsage(initial?.id ?? null);
  const draft = useFormDraft({
    form: `boardgame.${initial?.id ?? "new"}`,
    fields: BOARDGAME_DRAFT_FIELDS,
    value: boardgameDraftOf(form, logo.draft),
    onResume: kept => {
      update(formOfDraft(kept));
      logo.restore(kept.logo);
    },
  });

  const failure = editing
    ? "Modification impossible."
    : "Ajout impossible. Réessaie.";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (form.name.trim() === "") {
      return;
    }

    const invalid = submitError(form);

    if (invalid) {
      setFormError(invalid);

      return;
    }

    setSubmitting(true);
    setFormError(null);
    await save();
    setSubmitting(false);
  }

  // Resolves the logo, then hands the built boardgame over. On create the
  // parent navigates away; on edit it stays, so the button is re-enabled for
  // further tweaks.
  async function save() {
    try {
      const resolved = await logo.resolve();

      if (!resolved.ok) {
        setFormError(resolved.reason);

        return;
      }

      await onSubmit(
        boardgameInputOf(form, resolved.url, initial?.scoring ?? null),
        initial?.id ?? null,
      );

      if (initial === null) {
        draft.forget();
      } else {
        // An edit stays on screen: on the saved logo, as a reload would show it.
        draft.saved(boardgameDraftOf(form, logo.settle(resolved.url)));
      }
    } catch (cause) {
      reportError(cause, "boardgame-save");
      setFormError(failure);
    }
  }

  function cancel() {
    draft.forget();
    onCancel();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-xl border border-black/10 p-4 dark:border-white/10"
    >
      <DraftNotice draft={draft} />
      <DescriptionFields form={form} onChange={update} />
      <TurnsFieldset form={form} onChange={update} />
      <PlayOptionsFields form={form} onChange={update} />
      <DiceFieldset form={form} onChange={update} />
      <LogoField
        logo={logo}
        kept={keptLogoOf(initial, logo.editing)}
        canCancel={Boolean(initial?.logoUrl)}
        onError={setFormError}
      />
      <ScoringFieldset
        form={form}
        onChange={update}
        usage={categoryUsage}
        lines={savedLines(form)}
      />

      <ErrorText message={formError} />

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={
            submitting ||
            logo.uploading ||
            logo.checkingUrl ||
            form.name.trim() === ""
          }
          className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {editing ? "Enregistrer" : "Ajouter"}
        </button>
        <button
          type="button"
          onClick={cancel}
          className="rounded-lg border border-black/10 px-4 py-2 transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
        >
          Annuler
        </button>
        {saved ? (
          <span // NOSONAR: accessibility is out of scope; no <output> here.
            role="status"
            className="flex items-center text-sm font-medium text-emerald-600 dark:text-emerald-400"
          >
            Enregistré ✓
          </span>
        ) : null}
      </div>
    </form>
  );
}
