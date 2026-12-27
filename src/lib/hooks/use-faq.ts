"use client";

import { useCallback, useState } from "react";

import type {
  FaqEntry,
  FaqEntryId,
  FaqEntryUpdate,
  NewFaqEntry,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getFaqRepository } from "@/lib/repositories";
import { createWriteGate } from "@/lib/ui/write-gate";
import { useReload } from "./use-reload";

export interface UseFaq {
  entries: FaqEntry[];
  loading: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
  add: (input: NewFaqEntry) => Promise<void>;
  edit: (id: FaqEntryId, patch: FaqEntryUpdate) => Promise<void>;
  remove: (id: FaqEntryId) => Promise<void>;
  reorder: (
    changes: Array<{ id: FaqEntryId; sortOrder: number }>,
  ) => Promise<void>;
}

/**
 * The whole FAQ, loaded once. Every scope comes down together — it is a
 * handful of questions per game, and having them all in hand is what makes
 * searching across games (and Boardmate itself) a single filter.
 */
export function useFaq(): UseFaq {
  const repo = getFaqRepository();
  const [entries, setEntries] = useState<FaqEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The list is changed in place rather than read again after a write, so a
  // read must not land over one still on its way.
  const [gate] = useState(createWriteGate);

  const reload = useReload(
    useCallback(
      async live => {
        try {
          const list = await gate.read(() => repo.list());

          if (live()) {
            setEntries(list);
            setError(null);
          }
        } catch (cause) {
          reportError(cause, "faq-load");
          if (live()) {
            setError("Impossible de charger la FAQ.");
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

  const add = useCallback(
    (input: NewFaqEntry) =>
      gate.write(async () => {
        const created = await repo.create(input);

        setEntries(prev => [...prev, created]);
      }),
    [repo, gate],
  );

  const edit = useCallback(
    (id: FaqEntryId, patch: FaqEntryUpdate) =>
      gate.write(async () => {
        const saved = await repo.update(id, patch);

        setEntries(prev => prev.map(e => (e.id === id ? saved : e)));
      }),
    [repo, gate],
  );

  const remove = useCallback(
    (id: FaqEntryId) =>
      gate.write(async () => {
        await repo.remove(id);
        setEntries(prev => prev.filter(e => e.id !== id));
      }),
    [repo, gate],
  );

  const reorder = useCallback(
    async (changes: Array<{ id: FaqEntryId; sortOrder: number }>) => {
      // Applied locally first: the list must move under the finger, not after
      // the round trip.
      const orders = new Map(changes.map(c => [c.id, c.sortOrder]));
      setEntries(prev =>
        prev.map(e => {
          const sortOrder = orders.get(e.id);

          return sortOrder === undefined ? e : { ...e, sortOrder };
        }),
      );
      await gate.write(() => repo.reorder(changes));
    },
    [repo, gate],
  );

  return { entries, loading, error, reload, add, edit, remove, reorder };
}
