"use client";

import { useEffect } from "react";

import type { Extension, ExtensionId } from "@/lib/domain";
import { type PartyTable, withoutRetired } from "@/lib/ui/party-draft";

/**
 * Whether extensions were chosen (a resumed draft's) before the game's list has
 * been read: nothing can be recorded on them yet.
 */
export function extensionsPending(
  chosen: readonly ExtensionId[],
  offered: Extension[] | null,
): boolean {
  return chosen.length > 0 && offered === null;
}

/**
 * Takes off the table the extensions and scenarios the game no longer offers,
 * which only a resumed draft can still name. `offered` is `null` until the
 * game's list has been read.
 */
export function useDropRetired(
  offered: Extension[] | null,
  {
    extensionIds,
    scenarioByExtension,
  }: Pick<PartyTable, "extensionIds" | "scenarioByExtension">,
  onDrop: (kept: NonNullable<ReturnType<typeof withoutRetired>>) => void,
) {
  useEffect(() => {
    if (offered === null) {
      return;
    }

    const kept = withoutRetired({ extensionIds, scenarioByExtension }, offered);

    if (kept !== null) {
      onDrop(kept);
    }
  }, [offered, extensionIds, scenarioByExtension, onDrop]);
}
