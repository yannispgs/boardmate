"use client";

import { type FormEvent, useMemo, useState } from "react";
import { ConfigFieldList } from "@/components/ConfigFieldList";
import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import { LoadError } from "@/components/LoadError";
import { useConfirm } from "@/components/use-confirm";
import {
  configDraft,
  configDraftFields,
  draftedName,
  draftedValues,
} from "@/lib/config/config-draft";
import {
  buildDefaults,
  collectFieldErrors,
  validateConfigValues,
} from "@/lib/config/validation";
import type {
  BoardgameId,
  Config,
  ConfigId,
  ConfigTemplate,
  ConfigValues,
  FieldSpec,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { useConfigs } from "@/lib/hooks/use-configs";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { ConfigCardList } from "./ConfigCardList";
import { ConfigDefaultsEditor } from "./ConfigDefaultsEditor";
import { ConfigTemplateEditor } from "./ConfigTemplateEditor";

interface FormInit {
  name: string;
  values: ConfigValues;
  editingId: ConfigId | null;
  /**
   * Which draft the form is kept under. A copy has its own, named after the
   * configuration copied: it must not be filled with a new one's typing.
   */
  draft: string;
}

const sectionHeading =
  "text-sm font-semibold uppercase tracking-wide text-zinc-400";

/** Human-readable rendering of a field's default value for the summary. */
function formatDefault(field: FieldSpec, value: unknown): string {
  if (field.type === "boolean") {
    return value ? "Oui" : "Non";
  }

  if (field.type === "enum") {
    return field.options.find(o => o.value === value)?.label ?? "—";
  }

  // Anything that isn't a primitive would print as "[object Object]".
  if (
    typeof value === "number" ||
    (typeof value === "string" && value !== "")
  ) {
    return String(value);
  }

  return "—";
}

export function ConfigsManager({
  boardgameId,
}: Readonly<{ boardgameId: BoardgameId }>) {
  const {
    template,
    templateRead,
    configs,
    loading,
    error,
    reload,
    saveConfig,
    removeConfig,
    saveDefaults,
    saveFields,
  } = useConfigs(boardgameId);

  const [formInit, setFormInit] = useState<FormInit | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [editingDefaults, setEditingDefaults] = useState(false);
  const [editingFields, setEditingFields] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { requestConfirm, confirmDialog } = useConfirm();

  function openForm(init: FormInit) {
    setEditingDefaults(false);
    setEditingFields(false);
    setFormInit(init);
    setFormKey(k => k + 1); // remount the form with fresh initial state
  }

  async function submitDefaults(defaults: ConfigValues) {
    await saveDefaults(defaults);
    setEditingDefaults(false);
  }

  async function submitFields(fields: FieldSpec[]) {
    await saveFields(fields);
    setEditingFields(false);
  }

  function openCreate() {
    openForm({
      name: "",
      values: template ? buildDefaults(template.fields) : {},
      editingId: null,
      draft: `config.${boardgameId}.new`,
    });
  }

  function startEdit(config: Config) {
    openForm({
      name: config.name,
      values: config.values,
      editingId: config.id,
      draft: `config.${boardgameId}.${config.id}`,
    });
  }

  // Duplicate: open the create form pre-filled with an existing config's values
  // (distinct name, no id) so saving makes a NEW config.
  function startDuplicate(config: Config) {
    openForm({
      name: `${config.name} (copie)`,
      values: config.values,
      editingId: null,
      draft: `config.${boardgameId}.copy.${config.id}`,
    });
  }

  async function submitConfig(
    name: string,
    values: ConfigValues,
    editingId: ConfigId | null,
  ) {
    await saveConfig(name, values, editingId ?? undefined);
    setFormInit(null);
  }

  function handleDelete(config: Config) {
    requestConfirm({
      message: `Supprimer la configuration « ${config.name} » ?`,
      confirmLabel: "Supprimer",
      onConfirm: () => deleteConfig(config),
    });
  }

  async function deleteConfig(config: Config) {
    setActionError(null);
    try {
      await removeConfig(config.id);
      if (formInit?.editingId === config.id) {
        setFormInit(null);
      }
    } catch (cause) {
      reportError(cause, "config-delete");
      setActionError("Suppression impossible.");
    }
  }

  // An unread configuration must not pass for a missing one: defining it again
  // would overwrite the one the game has.
  if (!templateRead && error !== null) {
    return <LoadError message={error} onRetry={reload} />;
  }

  if (loading || !templateRead) {
    return <p className="text-sm text-zinc-500">Chargement…</p>;
  }

  if (!template) {
    return (
      <section className="flex flex-col gap-3">
        <LoadError message={error} onRetry={reload} />
        <h2 className={sectionHeading}>Configuration par défaut</h2>
        {editingFields ? (
          <ConfigTemplateEditor
            boardgameId={boardgameId}
            initialFields={[]}
            onSave={submitFields}
            onCancel={() => setEditingFields(false)}
          />
        ) : (
          <div className="flex flex-col gap-3 rounded-xl border border-black/10 p-4 text-sm dark:border-white/10">
            <p className="text-zinc-500 dark:text-zinc-400">
              Ce jeu n&apos;a pas encore de configuration (timer, paramètres…).
            </p>
            <button
              type="button"
              onClick={() => setEditingFields(true)}
              className="self-start rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500"
            >
              Définir la configuration
            </button>
          </div>
        )}
      </section>
    );
  }

  const defaults = buildDefaults(template.fields);

  return (
    <div className="flex flex-col gap-8">
      <ErrorText message={actionError} />
      <LoadError message={error} onRetry={reload} />

      {/* 1 · The default configuration (pre-fills every new game / config). */}
      <section className="flex flex-col gap-3">
        <h2 className={sectionHeading}>Configuration par défaut</h2>
        {editingFields ? (
          <ConfigTemplateEditor
            boardgameId={boardgameId}
            initialFields={template.fields}
            onSave={submitFields}
            onCancel={() => setEditingFields(false)}
          />
        ) : null}

        {!editingFields && editingDefaults ? (
          <ConfigDefaultsEditor
            template={template}
            onSave={submitDefaults}
            onCancel={() => setEditingDefaults(false)}
          />
        ) : null}

        {/* Neither editor open: the read-only summary of the defaults. */}
        {!editingFields && !editingDefaults ? (
          <div className="flex flex-col gap-3 rounded-xl border border-black/10 p-4 dark:border-white/10">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
              {template.fields.map(field => (
                <div key={field.key} className="flex justify-between gap-3">
                  <dt className="text-zinc-500 dark:text-zinc-400">
                    {field.label}
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatDefault(field, defaults[field.key])}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormInit(null);
                  setEditingDefaults(true);
                }}
                className="self-start rounded-lg border border-black/10 px-4 py-2 font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
              >
                Modifier la configuration par défaut
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormInit(null);
                  setEditingFields(true);
                }}
                className="self-start rounded-lg border border-black/10 px-4 py-2 font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
              >
                Modifier les champs
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* 2 · Named custom configurations, reusable at launch. */}
      <section className="flex flex-col gap-3">
        <h2 className={sectionHeading}>Configurations personnalisées</h2>
        <ConfigCardList
          configs={configs}
          onDuplicate={startDuplicate}
          onEdit={startEdit}
          onDelete={handleDelete}
        />

        {formInit ? (
          <ConfigForm
            key={formKey}
            template={template}
            init={formInit}
            onSubmit={submitConfig}
            onCancel={() => setFormInit(null)}
          />
        ) : (
          <button
            type="button"
            onClick={openCreate}
            className="self-start rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500"
          >
            + Nouvelle configuration
          </button>
        )}
      </section>

      {confirmDialog}
    </div>
  );
}

function ConfigForm({
  template,
  init,
  onSubmit,
  onCancel,
}: Readonly<{
  template: ConfigTemplate;
  init: FormInit;
  onSubmit: (
    name: string,
    values: ConfigValues,
    editingId: ConfigId | null,
  ) => Promise<void>;
  onCancel: () => void;
}>) {
  const [name, setName] = useState(init.name);
  const [values, setValues] = useState<ConfigValues>(init.values);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const draftFields = useMemo(
    () => configDraftFields(template.fields, true),
    [template.fields],
  );
  const draft = useFormDraft({
    form: init.draft,
    fields: draftFields,
    value: configDraft(template.fields, values, name),
    onResume: kept => {
      setName(draftedName(kept));
      setValues(current => draftedValues(template.fields, kept, current));
    },
  });

  const editing = init.editingId !== null;

  function cancel() {
    draft.forget();
    onCancel();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      return;
    }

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
      await onSubmit(trimmed, result.data, init.editingId);
      draft.forget();
    } catch (cause) {
      reportError(cause, "config-save");
      setFormError("Enregistrement impossible. Réessaie.");
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-xl border border-black/10 p-4 dark:border-white/10"
    >
      <h2 className="text-sm font-semibold">
        {editing ? "Modifier la configuration" : "Nouvelle configuration"}
      </h2>
      <DraftNotice draft={draft} />
      <label className="flex flex-col gap-1">
        <span className="font-medium">Nom</span>
        <input
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="ex. Partie rapide"
          maxLength={80}
          className="rounded-lg border border-black/15 bg-white px-3 py-2 outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900"
        />
      </label>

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
          disabled={submitting || name.trim() === ""}
          className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {editing ? "Enregistrer la configuration" : "Créer"}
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
