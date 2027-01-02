"use client";

import { useCallback, useState } from "react";

import type { ScenarioSpec } from "@/lib/catan/scenario-spec";
import type {
  BoardgameId,
  Extension,
  ExtensionScenario,
  ExtensionScenarioId,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getExtensionRepository } from "@/lib/repositories";
import { createWriteGate } from "@/lib/ui/write-gate";
import { useReload } from "./use-reload";

/** One list for all: a fresh one would read as a change on every render. */
const NONE: Extension[] = [];

/**
 * The active extensions available for a base game (empty when none / while
 * loading). Reloads when the base game changes.
 */
export function useExtensions(baseGameId: BoardgameId | null): Extension[] {
  return useReadExtensions(baseGameId) ?? NONE;
}

/** {@link useExtensions}, but `null` until this game's list has been read. */
export function useReadExtensions(
  baseGameId: BoardgameId | null,
): Extension[] | null {
  const [read, setRead] = useState<{
    of: BoardgameId;
    list: Extension[];
  } | null>(null);

  useReload(
    useCallback(
      async live => {
        if (baseGameId === null) {
          return;
        }

        try {
          const list = await getExtensionRepository().listByBase(baseGameId);

          if (live()) {
            setRead({ of: baseGameId, list });
          }
        } catch (cause) {
          reportError(cause, "extensions-load");
          // Unread reads as none — or as what was already read of this game.
        }
      },
      [baseGameId],
    ),
  );

  return read !== null && read.of === baseGameId ? read.list : null;
}

/**
 * Every active extension, all games together (empty while loading). What a
 * screen spanning the whole catalogue needs — the FAQ has a section per
 * extension and has to name the one an entry belongs to.
 */
export function useAllExtensions(): Extension[] {
  return useListedExtensions(false);
}

/**
 * Every extension a party may have been played with, the retired ones included
 * (empty while loading) — what the stats read a past party's sheet and goal
 * tiles from.
 */
export function usePlayedExtensions(): Extension[] {
  return useListedExtensions(true);
}

function useListedExtensions(withRetired: boolean): Extension[] {
  const [extensions, setExtensions] = useState<Extension[]>([]);

  useReload(
    useCallback(
      async live => {
        try {
          const list = await getExtensionRepository().listAll({ withRetired });

          if (live()) {
            setExtensions(list);
          }
        } catch (cause) {
          reportError(cause, "extensions-list");
          // Unread reads as none — or as what was already read.
        }
      },
      [withRetired],
    ),
  );

  return extensions;
}

/** A scenario on its way to the database — no id yet if it's a new one. */
export interface ScenarioDraft {
  id: ExtensionScenarioId | null;
  name: string;
  targetScore: number | null;
  boardSpec: ScenarioSpec;
}

/** The scenarios of one extension, and the two ways of changing them. */
export interface ScenarioStore {
  scenarios: ExtensionScenario[];
  /** The game the extension belongs to — where its scenarios are managed. */
  baseGameId: BoardgameId | null;
  loading: boolean;
  save(draft: ScenarioDraft): Promise<void>;
  remove(id: ExtensionScenarioId): Promise<void>;
}

/**
 * The scenarios authored for one extension, found by its stable key — what the
 * Marins generator lists and its editor writes to. Every write reloads the list,
 * so the screen never has to guess what the database made of it.
 *
 * A screen that was served the extension already — the game's extensions page
 * renders it server-side — hands it over as `initial` and shows its scenarios
 * straight away, instead of blanking on a round-trip it has already paid for.
 */
export function useScenarios(
  key: string,
  initial: Extension | null = null,
): ScenarioStore {
  const [extension, setExtension] = useState<Extension | null>(initial);
  const [loading, setLoading] = useState(initial === null);
  // A read must not land over a write and the reload that follows it.
  const [gate] = useState(createWriteGate);

  const reload = useCallback(async () => {
    const found = await getExtensionRepository().getByKey(key);

    setExtension(found);
  }, [key]);

  useReload(
    useCallback(
      async live => {
        try {
          const found = await gate.read(() =>
            getExtensionRepository().getByKey(key),
          );

          if (live()) {
            setExtension(found);
          }
        } catch (cause) {
          reportError(cause, "scenarios-load");
          // Unread shows no scenario, or the ones already there.
        } finally {
          if (live()) {
            setLoading(false);
          }
        }
      },
      [key, gate],
    ),
  );

  const save = useCallback(
    (draft: ScenarioDraft) =>
      gate.write(async () => {
        const repo = getExtensionRepository();

        if (draft.id !== null) {
          await repo.updateScenario(draft.id, {
            name: draft.name,
            targetScore: draft.targetScore,
            boardSpec: draft.boardSpec,
          });
        } else {
          if (extension === null) {
            throw new Error("Extension introuvable.");
          }

          await repo.createScenario({
            extensionId: extension.id,
            name: draft.name,
            targetScore: draft.targetScore,
            boardSpec: draft.boardSpec,
            sortOrder: extension.scenarios.length,
          });
        }

        await reload();
      }),
    [extension, reload, gate],
  );

  const remove = useCallback(
    (id: ExtensionScenarioId) =>
      gate.write(async () => {
        await getExtensionRepository().deleteScenario(id);
        await reload();
      }),
    [reload, gate],
  );

  return {
    scenarios: extension?.scenarios ?? [],
    baseGameId: extension?.baseGameId ?? null,
    loading,
    save,
    remove,
  };
}
