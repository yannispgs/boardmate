"use client";

import { useEffect, useState } from "react";

import type { ConfigValues, PopulatedGame, TurnSchedule } from "@/lib/domain";
import { justEnded } from "@/lib/game/chained-game";
import {
  changedScheduleValues,
  readStoredSchedule,
  scheduleStorageKey,
} from "@/lib/game/turn-schedule";
import { getConfigRepository } from "@/lib/repositories";

export interface TimerToConfig {
  /** What the party was timed on, against its configuration; null: no offer. */
  offer: { own: TurnSchedule; configName: string } | null;
  busy: boolean;
  error: string | null;
  /** The configuration the settings went into, once they did. */
  savedTo: string | null;
  save: () => Promise<void>;
  dismiss: () => void;
}

/**
 * The timer settings a party was played on, offered to its configuration once
 * it is over — when they differ from it, and only on the phone that set them,
 * since that is the only one that knows them. Asked while the table is still
 * there; a party closed long ago just drops what its phone still held.
 *
 * `allowed` is the right to rewrite the configuration, checked by the caller:
 * without it the offer is never made, and the settings go as before. Null
 * while it is still being read: nothing is decided, and nothing dropped, yet.
 */
export function useTimerToConfig(
  game: PopulatedGame,
  allowed: boolean | null,
): TimerToConfig {
  const key = scheduleStorageKey(game.id);
  const [pending, setPending] = useState<{
    own: TurnSchedule;
    values: ConfigValues;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const config = game.config;

  // Read after the first paint: storage is the browser's.
  useEffect(() => {
    if (allowed === null) {
      return;
    }

    const own = readStoredSchedule(window.localStorage.getItem(key));
    const values =
      own === null ? null : changedScheduleValues(own, game.turnSchedule);

    if (
      own === null ||
      values === null ||
      config === null ||
      !allowed ||
      !justEnded(game.endedAt, Date.now())
    ) {
      window.localStorage.removeItem(key);
      setPending(null);

      return;
    }

    setPending({ own, values });
  }, [key, game.turnSchedule, game.endedAt, config, allowed]);

  function dismiss() {
    window.localStorage.removeItem(key);
    setPending(null);
  }

  async function save() {
    if (pending === null || config === null) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const repo = getConfigRepository();
      // Read again rather than trusted from the party: the configuration may
      // have been edited while it was being played.
      const current = await repo.get(config.id);

      await repo.update(config.id, {
        values: { ...current?.values, ...pending.values },
      });
      dismiss();
      setSavedTo(config.name);
    } catch {
      setError("Enregistrement impossible. Réessaie.");
    } finally {
      setBusy(false);
    }
  }

  return {
    offer:
      pending === null || config === null
        ? null
        : { own: pending.own, configName: config.name },
    busy,
    error,
    savedTo,
    save,
    dismiss,
  };
}
