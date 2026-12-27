"use client";

import { useCallback, useState } from "react";

import type { BoardgameId } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { breakdownUsage } from "@/lib/game/category-stats";
import { getGameRepository } from "@/lib/repositories";
import { useReload } from "./use-reload";

const NONE: Record<string, number> = {};

/**
 * How many finished games already hold points under each category key of a
 * boardgame, so the score sheet editor can say what a deletion would bury.
 *
 * Empty while a boardgame is being created (`null`): nothing can have been
 * recorded against a game that does not exist yet, and the editor then needs no
 * round trip at all.
 *
 * Parties played in teams are counted on purpose: this is no stat but what a
 * deletion would bury, and their points under a key are buried all the same.
 */
export function useCategoryUsage(
  boardgameId: BoardgameId | null,
): Record<string, number> {
  const repo = getGameRepository();
  const [read, setRead] = useState<{
    of: BoardgameId;
    usage: Record<string, number>;
  } | null>(null);

  useReload(
    useCallback(
      async live => {
        if (boardgameId === null) {
          return;
        }

        try {
          const usage = breakdownUsage(await repo.listStats(), boardgameId);

          if (live()) {
            setRead({ of: boardgameId, usage });
          }
        } catch (cause) {
          reportError(cause, "category-usage");
          // A count we couldn't fetch must not stop the owner from editing his
          // sheet: no warning rather than no editor.
        }
      },
      [repo, boardgameId],
    ),
  );

  return read !== null && read.of === boardgameId ? read.usage : NONE;
}
