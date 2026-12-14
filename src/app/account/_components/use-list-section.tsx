"use client";

import { useCallback, useEffect, useState } from "react";

import type { ConfirmRequest } from "@/components/ConfirmDialog";
import { useConfirm } from "@/components/use-confirm";

/**
 * What the devices and the Claude connections lists share (and the owner's
 * Administration › Connexions): load the list (an
 * unreadable one shows as empty with its error), ask for a confirmation, run
 * the confirmed action (its own error on failure), then load again.
 *
 * `read` must be a stable function (declared outside the component).
 */
export function useListSection<T>(read: () => Promise<T[]>, readError: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { requestConfirm, confirmDialog } = useConfirm();

  const load = useCallback(async () => {
    try {
      setItems(await read());
    } catch {
      setItems([]);
      setError(readError);
    }
  }, [read, readError]);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Asks first; once confirmed, runs `action`, reporting `failure` if it
   * throws — a fixed text, or one chosen from the error.
   */
  function confirmThen(
    request: Omit<ConfirmRequest, "onConfirm">,
    action: () => Promise<void>,
    failure: string | ((error: unknown) => string),
  ) {
    requestConfirm({
      ...request,
      onConfirm: async () => {
        setError(null);
        let failed: string | null = null;
        try {
          await action();
        } catch (error_) {
          failed = typeof failure === "string" ? failure : failure(error_);
        }
        await load();
        // Set after the reload: a reload failing too must not hide what the
        // action itself said.
        if (failed !== null) {
          setError(failed);
        }
      },
    });
  }

  return {
    items,
    error,
    loading: items === null,
    empty: items?.length === 0 && error === null,
    confirmThen,
    confirmDialog,
  };
}
