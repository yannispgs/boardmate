"use client";

import { useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import {
  FAQ_DRAFT_FIELDS,
  FaqEntryForm,
  faqWriting,
} from "@/components/FaqEntryForm";
import { ListBody } from "@/components/ListBody";
import { LoadError } from "@/components/LoadError";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StickyActionBar } from "@/components/StickyActionBar";
import { useConfirm } from "@/components/use-confirm";
import { useSearch } from "@/components/use-search";
import type { FaqEntry, FaqEntryId, FaqKind, FaqScope } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import {
  entriesInScope,
  faqEmptyMessage,
  groupByScope,
  moveEntry,
  nextSortOrder,
  ofKind,
  scopeKey,
  scopeLabel,
  searchFaq,
} from "@/lib/game/faq";
import { useBoardgames } from "@/lib/hooks/use-boardgames";
import { useAllExtensions } from "@/lib/hooks/use-extensions";
import { useFaq } from "@/lib/hooks/use-faq";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { useMyPermissions } from "@/lib/hooks/use-my-permissions";
import { FaqEntryCardList } from "./FaqEntryCardList";
import { FaqScopePicker } from "./FaqScopePicker";

/** A question being written, new (`id: null`) or reworded. */
interface Draft {
  id: FaqEntryId | null;
  kind: FaqKind;
  question: string;
  answer: string;
}

/** What the draft is read against while no form is open. */
const BLANK = { kind: "question", question: "", answer: "" } as const;

export function FaqManager({
  initialScope = { kind: "app" },
}: Readonly<{
  /** The section to open on — a game reached from its own FAQ shortcut. */
  initialScope?: FaqScope;
}>) {
  const { entries, loading, error, reload, add, edit, remove, reorder } =
    useFaq();
  const { boardgames } = useBoardgames();
  const extensions = useAllExtensions();
  const [scope, setScope] = useState<FaqScope>(initialScope);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Two error slots, because they are read in two places: what the form did
  // wrong belongs under the form, what a tap on the list did wrong above it.
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Writing a question and curating the ones already there are separate
  // rights: the seeded « Joueur » role may add one and edit none.
  const { can } = useMyPermissions();
  const { requestConfirm, confirmDialog } = useConfirm();
  const { query, searchToggle, searchField } = useSearch({
    label: "Rechercher une question",
    placeholder: "Un mot de la question ou de la réponse",
  });
  const formDraft = useFormDraft({
    form: draft === null ? null : `faq.${draft.id ?? "new"}`,
    fields: FAQ_DRAFT_FIELDS,
    value: faqWriting(draft ?? BLANK, draft?.id === null ? scope : null),
    onResume: ({ section, ...written }) => {
      setDraft(open => open && { ...open, ...written });

      // A new entry goes back to the section it was being written in.
      if (section !== null) {
        setScope(section);
      }
    },
  });

  // A rule you are hunting for is worth finding whether or not you remember
  // which game it belongs to: searching leaves the open section and looks
  // everywhere, then shows the answers under the game they come from.
  const searching = query.trim() !== "";
  const found = searchFaq(entries, query);
  const shown = searching
    ? groupByScope(found)
    : [{ scope, entries: entriesInScope(entries, scope) }];
  const label = (of: FaqScope) => scopeLabel(of, boardgames, extensions);
  const visible = shown.reduce(
    (total, group) => total + group.entries.length,
    0,
  );

  function startAdding() {
    setFormError(null);
    setDraft({ id: null, ...BLANK });
  }

  function startEditing(entry: FaqEntry) {
    setFormError(null);
    // Editing an entry found by search opens its own section, so what is being
    // reworded stays in sight once the form closes.
    setScope(entry.scope);
    setDraft({
      id: entry.id,
      kind: entry.kind,
      question: entry.question,
      answer: entry.answer,
    });
  }

  async function save() {
    const question = draft?.question.trim() ?? "";
    const answer = draft?.answer.trim() ?? "";

    if (draft === null || question === "" || answer === "") {
      return;
    }

    setSubmitting(true);

    try {
      if (draft.id === null) {
        await add({
          scope,
          kind: draft.kind,
          question,
          answer,
          sortOrder: nextSortOrder(entries, scope),
        });
      } else {
        await edit(draft.id, { question, answer });
      }

      closeForm();
    } catch (cause) {
      reportError(cause, "faq-save");
      setFormError("Enregistrement impossible. Réessaie.");
    } finally {
      setSubmitting(false);
    }
  }

  /** Saved or cancelled: what was typed is not to come back. */
  function closeForm() {
    formDraft.forget();
    setDraft(null);
  }

  async function deleteEntry(entry: FaqEntry) {
    setActionError(null);

    try {
      await remove(entry.id);
    } catch (cause) {
      reportError(cause, "faq-delete");
      setActionError("Suppression impossible. Réessaie.");
    }
  }

  function confirmDelete(entry: FaqEntry) {
    requestConfirm({
      message: `Supprimer « ${entry.question} » ? Cette action est définitive.`,
      confirmLabel: "Supprimer",
      onConfirm: () => deleteEntry(entry),
    });
  }

  async function move(entry: FaqEntry, direction: "up" | "down") {
    setActionError(null);

    try {
      await reorder(moveEntry(entries, entry.id, direction));
    } catch (cause) {
      reportError(cause, "faq-reorder");
      setActionError("Réorganisation impossible. Réessaie.");
    }
  }

  return (
    <>
      <ScreenHeader
        title="FAQ"
        description="Les questions qu'on se repose à chaque partie, et leurs réponses."
        action={searchToggle}
      >
        {searchField}
      </ScreenHeader>

      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <ErrorText message={actionError} />

        <LoadError message={error} onRetry={reload} />

        {searching ? null : (
          <FaqScopePicker
            boardgames={boardgames.filter(game => game.isActive)}
            extensions={extensions}
            scope={scope}
            onChange={setScope}
          />
        )}

        <ListBody
          loading={loading}
          message={
            error === null
              ? faqEmptyMessage(entries.length, visible, query, label(scope))
              : null
          }
        >
          {/* A game's setup steps first, as their own list: they are read
              before anything is asked, and reordered among themselves. */}
          {shown.flatMap(group =>
            (["setup", "question"] as const).map(kind => (
              <FaqEntryCardList
                key={`${scopeKey(group.scope)}:${kind}`}
                title={
                  kind === "setup"
                    ? `Mise en place · ${label(group.scope)}`
                    : label(group.scope)
                }
                entries={ofKind(group.entries, kind)}
                onEdit={can("faq.update") ? startEditing : undefined}
                onDelete={can("faq.delete") ? confirmDelete : undefined}
                onMove={searching || !can("faq.update") ? undefined : move}
              />
            )),
          )}
        </ListBody>

        {/* The bar holds the form too, so it stays for whoever is editing —
            but an account that may neither add nor edit has nothing to put in
            it. */}
        {can("faq.create") || draft !== null ? (
          <StickyActionBar>
            {draft === null ? (
              <button
                type="button"
                onClick={startAdding}
                className="self-start rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500"
              >
                + Ajouter
              </button>
            ) : (
              <FaqEntryForm
                scopeLabel={label(scope)}
                kind={draft.kind}
                // Boardmate itself has nothing to set up.
                onKind={
                  scope.kind === "app"
                    ? undefined
                    : kind => setDraft({ ...draft, kind })
                }
                question={draft.question}
                answer={draft.answer}
                editing={draft.id !== null}
                error={formError}
                submitting={submitting}
                draft={formDraft}
                onQuestion={question => setDraft({ ...draft, question })}
                onAnswer={answer => setDraft({ ...draft, answer })}
                onSubmit={save}
                onCancel={closeForm}
              />
            )}
          </StickyActionBar>
        ) : null}

        {confirmDialog}
      </div>
    </>
  );
}
