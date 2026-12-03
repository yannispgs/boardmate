"use client";

import { useEffect, useState } from "react";
import type { PopulatedGame, TurnSchedule } from "@/lib/domain";
import { justEnded } from "@/lib/game/chained-game";
import {
  changedScheduleValues,
  readStoredSchedule,
  scheduleFits,
  scheduleStorageKey,
  scheduleValues,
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
 * The whole schedule is written, not only what differs from the party's copy:
 * the configuration then reads what the card said, whatever it was edited to
 * meanwhile. And only within its template's bounds — the timer sheet takes a
 * wider range, and a value out of them would leave a configuration that no
 * longer launches a party; such settings are not offered.
 *
 * `allowed` is the right to rewrite the configuration, checked by the caller:
 * without it the offer is not made. Null while it is still being read. Neither
 * drops what the phone holds — a failed read is no answer — only the party
 * growing cold does.
 */
export function useTimerToConfig(
  game: PopulatedGame,
  allowed: boolean | null,
): TimerToConfig {
  const key = scheduleStorageKey(game.id);
  const [own, setOwn] = useState<TurnSchedule | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const config = game.config;

  // Read after the first paint: storage is the browser's.
  useEffect(() => {
    const stored = readStoredSchedule(window.localStorage.getItem(key));

    if (
      stored === null ||
      changedScheduleValues(stored, game.turnSchedule) === null ||
      config === null ||
      !justEnded(game.endedAt, Date.now())
    ) {
      window.localStorage.removeItem(key);
      setOwn(null);

      return;
    }

    if (allowed !== true) {
      setOwn(null);

      return;
    }

    let cancelled = false;

    getConfigRepository()
      .getTemplate(config.boardgameId)
      .then(template => {
        const fits = scheduleFits(
          template?.fields ?? [],
          config.values,
          stored,
        );

        if (!cancelled) {
          setOwn(fits ? stored : null);
        }
      })
      .catch(() => {
        // Unsure it fits: not offered this time, and kept for a reload.
        if (!cancelled) {
          setOwn(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [key, game.turnSchedule, game.endedAt, config, allowed]);

  function dismiss() {
    window.localStorage.removeItem(key);
    setOwn(null);
  }

  async function save() {
    if (own === null || config === null) {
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
        values: { ...current?.values, ...scheduleValues(own) },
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
      own === null || config === null ? null : { own, configName: config.name },
    busy,
    error,
    savedTo,
    save,
    dismiss,
  };
}
