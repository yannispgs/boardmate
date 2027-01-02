"use client";

import { type FormEvent, useMemo, useState } from "react";

import { ConfigFieldList } from "@/components/ConfigFieldList";
import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import {
  configDraft,
  configDraftFields,
  draftedValues,
} from "@/lib/config/config-draft";
import {
  buildDefaults,
  collectFieldErrors,
  validateConfigValues,
} from "@/lib/config/validation";
import type { ConfigTemplate, ConfigValues } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { useFormDraft } from "@/lib/hooks/use-form-draft";

/**
 * Edits a boardgame's *default* configuration — the values (timer included) that
 * pre-fill every new config for this game. Reuses {@link ConfigField} so the
 * defaults are tuned from the UI instead of the seed data. Pre-filled from the
 * template's current defaults; saved back onto the template.
 */
export function ConfigDefaultsEditor({
  template,
  onSave,
  onCancel,
}: Readonly<{
  template: ConfigTemplate;
  onSave: (defaults: ConfigValues) => Promise<void>;
  onCancel: () => void;
}>) {
  const [values, setValues] = useState<ConfigValues>(() =>
    buildDefaults(template.fields),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const draftFields = useMemo(
    () => configDraftFields(template.fields, false),
    [template.fields],
  );
  const draft = useFormDraft({
    form: `config-defaults.${template.boardgameId}`,
    fields: draftFields,
    value: configDraft(template.fields, values),
    onResume: kept => {
      setValues(current => draftedValues(template.fields, kept, current));
    },
  });

  function cancel() {
    draft.forget();
    onCancel();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const result = validateConfigValues(template.fields, values);
    if (!result.success) {
      setFieldErrors(collectFieldErrors(result.error));
      setFormError("Certains champs sont invalides.");
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    setFormError(null);
    try {
      // On success the parent unmounts this form; no need to reset state.
      await onSave(result.data);
      draft.forget();
    } catch (cause) {
      reportError(cause, "config-defaults");
      setFormError("Enregistrement impossible. Réessaie.");
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-xl border border-black/10 p-4 dark:border-white/10"
    >
      <p className="text-xs text-zinc-500">
        Ces valeurs pré-remplissent chaque nouvelle configuration de ce jeu.
      </p>

      <DraftNotice draft={draft} />

      <ConfigFieldList
        fields={template.fields}
        values={values}
        errors={fieldErrors}
        onChange={(key, v) => setValues(prev => ({ ...prev, [key]: v }))}
      />

      <ErrorText message={formError} />

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          Enregistrer les valeurs par défaut
        </button>
        <button
          type="button"
          onClick={cancel}
          className="rounded-lg border border-black/10 px-4 py-2 transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
