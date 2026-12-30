"use client";

import { useState } from "react";
import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { reportError } from "@/lib/errors/report-error";
import { useFeedback } from "@/lib/hooks/use-feedback";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { useMyPermissions } from "@/lib/hooks/use-my-permissions";
import type { DraftFields } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";
import { FeedbackCardList } from "./FeedbackCardList";

/** Mirrors the database's own limit. */
const MAX_MESSAGE = 2000;

const DRAFT_FIELDS: DraftFields<{ message: string }> = {
  message: { label: "Votre retour", schema: z.string().max(MAX_MESSAGE) },
};

/** The "Retours" idea box: a form to add an idea, then the list of ideas. */
export function FeedbackManager() {
  const { items, loading, error, reload, submit } = useFeedback();
  // Reading the box and filing into it are separate rights: an account can be
  // let in to see what has already been asked without being able to ask.
  const { can } = useMyPermissions();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const draft = useFormDraft({
    form: can("feedback.create") ? "feedback" : null,
    fields: DRAFT_FIELDS,
    value: { message },
    onResume: resumed => setMessage(resumed.message),
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length === 0 || busy) {
      return;
    }

    setBusy(true);
    setSendError(null);
    try {
      await submit({ message: trimmed });
      setMessage("");
      setSent(true);
      draft.forget();
    } catch (cause) {
      reportError(cause, "feedback-send");
      setSendError("Impossible d'envoyer le retour.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {can("feedback.create") ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          <DraftNotice draft={draft} />
          <textarea
            value={message}
            onChange={e => {
              setMessage(e.target.value);
              setSent(false);
            }}
            rows={4}
            maxLength={MAX_MESSAGE}
            placeholder="Une idée, un bug, une amélioration…"
            aria-label="Votre retour"
            className="w-full resize-y rounded-xl border border-black/15 bg-white px-3 py-2 outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900"
          />
          <ErrorText message={sendError} />
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={busy || message.trim().length === 0}
              className="self-start rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
            >
              Envoyer
            </button>
            {sent ? (
              <span className="text-sm text-emerald-600 dark:text-emerald-400">
                Merci, c&apos;est noté !
              </span>
            ) : null}
          </div>
        </form>
      ) : null}

      <LoadError message={error} onRetry={reload} />

      <ListState
        loading={loading}
        empty={items.length === 0 && error === null}
        emptyLabel={<>Aucun retour pour l&apos;instant.</>}
      >
        <FeedbackCardList items={items} />
      </ListState>
    </div>
  );
}
