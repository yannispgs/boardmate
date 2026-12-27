"use client";

import { useCallback, useState } from "react";

import type { ConfirmRequest } from "@/components/ConfirmDialog";
import {
  type ActionFailure,
  runThenReload,
} from "@/components/run-then-reload";
import { useConfirm } from "@/components/use-confirm";
import { reportError } from "@/lib/errors/report-error";
import { useReload } from "@/lib/hooks/use-reload";

/**
 * What the devices and the Claude connections lists share (and the owner's
 * Administration › Connexions): load the list (an
 * unreadable one shows as empty with its error, unless it was read before), ask for a confirmation, run
 * the confirmed action (its own error on failure), then load again.
 *
 * `read` must be a stable function (declared outside the component).
 */
export function useListSection<T>(read: () => Promise<T[]>, readError: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { requestConfirm, confirmDialog } = useConfirm();

  const load = useReload(
    useCallback(
      async live => {
        try {
          const list = await read();

          if (live()) {
            setItems(list);
            // What an action said stays: only the reading is settled here.
            setError(current => (current === readError ? null : current));
          }
        } catch (cause) {
          reportError(cause, "account-list");
          if (live()) {
            setItems(current => current ?? []);
            setError(readError);
          }
        }
      },
      [read, readError],
    ),
  );

  /**
   * Asks first; once confirmed, runs `action`, reporting `failure` if it
   * throws — a fixed text, or one chosen from the error.
   */
  function confirmThen(
    request: Omit<ConfirmRequest, "onConfirm">,
    action: () => Promise<void>,
    failure: ActionFailure,
  ) {
    requestConfirm({
      ...request,
      onConfirm: () => runThenReload(action, failure, { load, setError }),
    });
  }

  return {
    items,
    error,
    /** Reads the list again, offered only when that is what failed. */
    retry: error === readError ? load : undefined,
    loading: items === null,
    empty: items?.length === 0 && error === null,
    confirmThen,
    confirmDialog,
  };
}
