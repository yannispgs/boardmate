"use client";

import { useCallback, useState } from "react";

import type { Feedback, NewFeedback } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getFeedbackRepository } from "@/lib/repositories";
import { createWriteGate } from "@/lib/ui/write-gate";
import { useReload } from "./use-reload";

interface UseFeedback {
  items: Feedback[];
  loading: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
  submit: (input: NewFeedback) => Promise<void>;
}

/** Loads the feedback box (newest first) and appends locally on submit. */
export function useFeedback(): UseFeedback {
  const repo = getFeedbackRepository();
  const [items, setItems] = useState<Feedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // An idea is added to the list in place, so a read must not land over one
  // still on its way.
  const [gate] = useState(createWriteGate);

  const reload = useReload(
    useCallback(
      async live => {
        try {
          const list = await gate.read(() => repo.list());

          if (live()) {
            setItems(list);
            setError(null);
          }
        } catch (cause) {
          reportError(cause, "feedback-load");
          if (live()) {
            setError("Impossible de charger les retours.");
          }
        } finally {
          if (live()) {
            setLoading(false);
          }
        }
      },
      [repo, gate],
    ),
  );

  const submit = useCallback(
    (input: NewFeedback) =>
      gate.write(async () => {
        const created = await repo.create(input);

        setItems(prev => [created, ...prev]);
      }),
    [repo, gate],
  );

  return { items, loading, error, reload, submit };
}
