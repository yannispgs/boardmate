"use client";

import { useCallback, useEffect, useState } from "react";

import type {
  BoardgameId,
  Config,
  ConfigId,
  ConfigTemplate,
  ConfigValues,
  FieldSpec,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getConfigRepository } from "@/lib/repositories";
import { createWriteGate } from "@/lib/ui/write-gate";
import { useRefreshOnReturn } from "./use-refresh-on-return";
import { useReload } from "./use-reload";

interface UseConfigs {
  template: ConfigTemplate | null;
  /** The template was read: only then does `null` mean the game has none. */
  templateRead: boolean;
  configs: Config[];
  loading: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
  saveConfig: (
    name: string,
    values: ConfigValues,
    id?: ConfigId,
  ) => Promise<void>;
  removeConfig: (id: ConfigId) => Promise<void>;
  /** Rewrites the template's field defaults (the pre-fill for new configs). */
  saveDefaults: (defaults: ConfigValues) => Promise<void>;
  /** Creates or replaces the template's field definitions (the config schema). */
  saveFields: (fields: FieldSpec[]) => Promise<void>;
}

/**
 * Loads the config template for a boardgame plus its config instances, and
 * keeps the instances in sync (refetch after local mutation and on Realtime).
 * The template is fixed (authored as data) so it is fetched once, and again
 * when the network returns.
 */
export function useConfigs(boardgameId: BoardgameId): UseConfigs {
  const repo = getConfigRepository();
  const [template, setTemplate] = useState<ConfigTemplate | null>(null);
  const [templateRead, setTemplateRead] = useState(false);
  const [configs, setConfigs] = useState<Config[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  // Saving the template puts it on screen straight away: a read must not land
  // over it.
  const [gate] = useState(createWriteGate);

  const refresh = useCallback(async () => {
    try {
      setConfigs(await repo.list(boardgameId));
      setError(null);
    } catch (cause) {
      reportError(cause, "configs-load");
      setError("Impossible de charger les configurations.");
    } finally {
      setLoading(false);
    }
  }, [repo, boardgameId]);

  const reloadTemplate = useReload(
    useCallback(
      async live => {
        try {
          const read = await gate.read(() => repo.getTemplate(boardgameId));

          if (live()) {
            // A session that could not be renewed reads nothing either: that
            // does not take away the template this game was seen to have.
            setTemplate(
              shown =>
                read ?? (shown?.boardgameId === boardgameId ? shown : null),
            );
            setTemplateRead(true);
            setTemplateError(null);
          }
        } catch (cause) {
          reportError(cause, "config-template-load");
          if (live()) {
            setTemplateError("Impossible de charger le modèle.");
          }
        }
      },
      [repo, boardgameId, gate],
    ),
  );

  useEffect(() => {
    refresh();

    return repo.subscribe(() => {
      refresh();
    });
  }, [repo, refresh]);

  useRefreshOnReturn(refresh);

  const reload = useCallback(async () => {
    await Promise.all([reloadTemplate(), refresh()]);
  }, [reloadTemplate, refresh]);

  const saveConfig = useCallback(
    async (name: string, values: ConfigValues, id?: ConfigId) => {
      if (id) {
        await repo.update(id, { name, values });
      } else {
        await repo.create({ boardgameId, name, values });
      }
      await refresh();
    },
    [repo, boardgameId, refresh],
  );

  const removeConfig = useCallback(
    async (id: ConfigId) => {
      await repo.remove(id);
      await refresh();
    },
    [repo, refresh],
  );

  const saveDefaults = useCallback(
    (defaults: ConfigValues) =>
      gate.write(async () => {
        setTemplate(await repo.updateTemplateDefaults(boardgameId, defaults));
      }),
    [repo, boardgameId, gate],
  );

  const saveFields = useCallback(
    (fields: FieldSpec[]) =>
      gate.write(async () => {
        setTemplate(await repo.saveTemplateFields(boardgameId, fields));
      }),
    [repo, boardgameId, gate],
  );

  return {
    template,
    templateRead,
    configs,
    loading,
    error: templateError ?? error,
    reload,
    saveConfig,
    removeConfig,
    saveDefaults,
    saveFields,
  };
}
