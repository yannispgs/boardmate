"use client";

import { useCallback, useRef, useState } from "react";

import type { AuditEntry } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getAuditRepository } from "@/lib/repositories";
import { createWriteGate } from "@/lib/ui/write-gate";
import { useReload } from "./use-reload";

interface UseAuditLog {
  entries: AuditEntry[];
  loading: boolean;
  /** A page is on its way; the list already shows what came before it. */
  loadingMore: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
  /** There may be older entries behind the ones already read. */
  hasMore: boolean;
  loadMore: () => Promise<void>;
}

/** How many entries one page holds; the repository defaults to the same. */
const PAGE_SIZE = 100;

const READ_FAILED = "Lecture de l'historique impossible. Réessaie.";

/**
 * The modification history, read a page at a time.
 *
 * Paged rather than pulled whole because this table only ever grows — it is the
 * one table in the app with no ceiling. The cursor is the last id read, not an
 * offset: the history is append-only, so nothing can slip between two pages.
 */
export function useAuditLog(): UseAuditLog {
  const repo = getAuditRepository();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  // An older page is appended to what is shown: the first one must not be
  // swapped underneath it.
  const [gate] = useState(createWriteGate);
  // Once older pages are on screen, the first one is no longer read again: the
  // new entries would push it down, and leave a hole before the second.
  const paged = useRef(false);

  const reload = useReload(
    useCallback(
      async live => {
        try {
          const page = await gate.read(() => repo.list({ limit: PAGE_SIZE }));

          if (!live()) {
            return;
          }

          if (!paged.current) {
            setEntries(page);
            setHasMore(page.length === PAGE_SIZE);
          }

          setError(null);
        } catch (cause) {
          reportError(cause, "audit-log");
          if (live()) {
            setError(READ_FAILED);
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

  const loadMore = useCallback(async () => {
    const oldest = entries.at(-1);

    if (oldest === undefined) {
      return;
    }

    setLoadingMore(true);
    setError(null);

    try {
      await gate.write(async () => {
        const page = await repo.list({ limit: PAGE_SIZE, before: oldest.id });

        paged.current = true;
        setHasMore(page.length === PAGE_SIZE);
        setEntries(current => [...current, ...page]);
      });
    } catch (cause) {
      reportError(cause, "audit-log-more");
      setError(READ_FAILED);
    } finally {
      setLoadingMore(false);
    }
  }, [entries, repo, gate]);

  return { entries, loading, loadingMore, error, reload, hasMore, loadMore };
}
