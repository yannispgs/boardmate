"use client";

import type { FormEvent } from "react";

import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import { OptionPicker } from "@/components/OptionPicker";
import type { BoardgameId, ExtensionId, FaqKind, FaqScope } from "@/lib/domain";
import type { FormDraft } from "@/lib/hooks/use-form-draft";
import { type DraftFields, draftId } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";

/** Mirrors the database's own limits, so a refusal is caught before the trip. */
const MAX_QUESTION = 300;
const MAX_ANSWER = 4000;

/** What is being written, as a draft keeps it. */
export interface FaqWriting {
  kind: FaqKind;
  question: string;
  answer: string;
  /**
   * Where a new entry is to be filed, once something is written. `null` until
   * then and for an entry being reworded: it is kept because it differs from
   * that, whichever section the form was opened on.
   */
  section: FaqScope | null;
}

export const FAQ_DRAFT_FIELDS: DraftFields<FaqWriting> = {
  kind: { label: "Type", schema: z.enum(["question", "setup"]) },
  question: { label: "Question", schema: z.string().max(MAX_QUESTION) },
  answer: { label: "Réponse", schema: z.string().max(MAX_ANSWER) },
  section: {
    label: "Rubrique",
    schema: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal("app") }),
        z.object({
          kind: z.literal("boardgame"),
          boardgameId: draftId<BoardgameId>(),
        }),
        z.object({
          kind: z.literal("extension"),
          extensionId: draftId<ExtensionId>(),
        }),
      ])
      .nullable(),
  },
};

/**
 * The value to keep for a form: `section` is where a new entry would be filed,
 * `null` for one being reworded.
 */
export function faqWriting(
  { kind, question, answer }: Omit<FaqWriting, "section">,
  section: FaqScope | null,
): FaqWriting {
  const written = question !== "" || answer !== "";

  return { kind, question, answer, section: written ? section : null };
}

/** What the form says, for a question and for a setup step. */
const WORDING: Record<
  FaqKind,
  {
    noun: string;
    /** The entry being edited, as « Modifier … » names it. */
    article: string;
    title: string;
    titleHint: string;
    body: string;
    bodyHint: string;
  }
> = {
  question: {
    noun: "question",
    article: "la question",
    title: "Question",
    titleHint: "La question qu'on se pose",
    body: "Réponse",
    bodyHint: "La réponse, telle qu'on la relit à table",
  },
  setup: {
    noun: "étape de mise en place",
    article: "l'étape",
    title: "Étape",
    titleHint: "Ce qu'on installe",
    body: "Détail",
    bodyHint: "Comment l'installer, tel qu'on le relit à table",
  },
};

/**
 * Writing a question and its answer, or a setup step and its detail, whether it
 * is a new one or one being reworded. Markup only — which section it lands in,
 * and what happens once it is saved, belong to the screen.
 */
export function FaqEntryForm({
  scopeLabel,
  kind = "question",
  onKind,
  question,
  answer,
  editing,
  error,
  submitting,
  draft,
  onQuestion,
  onAnswer,
  onSubmit,
  onCancel,
}: Readonly<{
  /** The section being written into, so the form says where it will land. */
  scopeLabel: string;
  kind?: FaqKind;
  /** Offers the choice between a question and a setup step, for a new entry. */
  onKind?: (kind: FaqKind) => void;
  question: string;
  answer: string;
  editing: boolean;
  error: string | null;
  submitting: boolean;
  /** What was taken back from a draft, said at the top of the form. */
  draft?: FormDraft;
  onQuestion: (value: string) => void;
  onAnswer: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}>) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  const incomplete = question.trim() === "" || answer.trim() === "";
  const words = WORDING[kind];

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2 rounded-xl border border-black/10 p-4 dark:border-white/10"
    >
      <h2 className="text-sm font-semibold">
        {editing
          ? `Modifier ${words.article}`
          : `Nouvelle ${words.noun} · ${scopeLabel}`}
      </h2>

      {draft === undefined ? null : <DraftNotice draft={draft} />}

      {onKind !== undefined && !editing ? (
        <OptionPicker
          variant="chips"
          label="Type"
          options={[
            { value: "question", label: "Question" },
            { value: "setup", label: "Mise en place" },
          ]}
          value={kind}
          onChange={value => onKind(value as FaqKind)}
        />
      ) : null}

      <input
        value={question}
        onChange={e => onQuestion(e.target.value)}
        placeholder={words.titleHint}
        aria-label={words.title}
        maxLength={MAX_QUESTION}
        className="rounded-lg border border-black/15 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900"
      />

      <textarea
        value={answer}
        onChange={e => onAnswer(e.target.value)}
        placeholder={words.bodyHint}
        aria-label={words.body}
        maxLength={MAX_ANSWER}
        rows={4}
        className="rounded-lg border border-black/15 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900"
      />

      <ErrorText message={error} />

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={submitting || incomplete}
          className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {editing ? "Enregistrer" : "Ajouter"}
        </button>

        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-black/10 px-4 py-2 transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
