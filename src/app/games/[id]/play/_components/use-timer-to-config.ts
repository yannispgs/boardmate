"use client";

import { useEffect, useState } from "react";
import { buildDefaults } from "@/lib/config/validation";
import type { PopulatedGame, TurnSchedule } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { justEnded } from "@/lib/game/chained-game";
import {
  readStoredSchedule,
  sameSchedule,
  scheduleFits,
  scheduleStorageKey,
  scheduleValues,
} from "@/lib/game/turn-schedule";
import { useRefreshOnReturn } from "@/lib/hooks/use-refresh-on-return";
import { getConfigRepository } from "@/lib/repositories";

export interface TimerToConfig {
  /**
   * What the party was timed on, and the configuration it was launched on —
   * `null` for the game's default one. Null as a whole: no offer.
   */
  offer: { own: TurnSchedule; configName: string | null } | null;
  busy: boolean;
  error: string | null;
  /** Where the settings went, once they did: « Rapide », or the default. */
  savedTo: SavedTo | null;
  /** Into the configuration the party was launched on (or the default one). */
  save: () => Promise<void>;
  /** Into a new configuration of that name, the rest of it as launched. */
  saveAs: (name: string) => Promise<void>;
  dismiss: () => void;
  /** Drops the message of an answer the table has walked away from. */
  clearError: () => void;
}

/** A configuration by name, or the game's default one. */
export type SavedTo = { name: string } | "default";

/**
 * The timer settings a party was played on, offered to its configuration once
 * it is over — when they differ from it, and only on the phone that set them,
 * since that is the only one that knows them. Asked while the table is still
 * there; a party closed long ago just drops what its phone still held.
 *
 * A party launched on the game's default configuration — every party, as the
 * table plays — is offered that default, or a new configuration holding the
 * defaults with this timer. One launched on a configuration of its own is
 * offered that one, or a new one copying it with this timer.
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
  const [savedTo, setSavedTo] = useState<SavedTo | null>(null);
  // Asked again when the network returns, unless the offer is already on screen:
  // a name may be being typed in it.
  const [asked, setAsked] = useState(0);
  const config = game.config;
  const configValues = game.configValues;
  const boardgameId = game.boardgameId;

  useRefreshOnReturn(() => {
    if (own === null) {
      setAsked(count => count + 1);
    }
  });

  // Read after the first paint: storage is the browser's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` only asks again
  useEffect(() => {
    const stored = readStoredSchedule(window.localStorage.getItem(key));

    if (
      stored === null ||
      sameSchedule(stored, game.turnSchedule) ||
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
      .getTemplate(boardgameId)
      .then(template => {
        const fields = template?.fields ?? [];
        const fits = scheduleFits(
          fields,
          configValues ?? config?.values ?? buildDefaults(fields),
          stored,
        );

        if (!cancelled) {
          setOwn(fits ? stored : null);
        }
      })
      .catch(cause => {
        reportError(cause, "timer-to-config-read");
        // Unsure it fits: not offered this time, and kept for a reload.
        if (!cancelled) {
          setOwn(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    key,
    game.turnSchedule,
    game.endedAt,
    config,
    configValues,
    boardgameId,
    allowed,
    asked,
  ]);

  function dismiss() {
    window.localStorage.removeItem(key);
    setOwn(null);
  }

  async function write(
    failure: string,
    run: (schedule: TurnSchedule) => Promise<SavedTo | { refused: string }>,
  ) {
    if (own === null) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const done = await run(own);

      if (typeof done === "object" && "refused" in done) {
        setError(done.refused);

        return;
      }

      dismiss();
      setSavedTo(done);
    } catch (cause) {
      reportError(cause, "timer-to-config");
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    await write("Enregistrement impossible. Réessaie.", async schedule => {
      const repo = getConfigRepository();

      if (config === null) {
        await repo.updateTemplateDefaults(
          boardgameId,
          scheduleValues(schedule),
        );

        return "default";
      }

      // Read again rather than trusted from the party: the configuration may
      // have been edited while it was being played.
      const current = await repo.get(config.id);

      await repo.update(config.id, {
        values: { ...current?.values, ...scheduleValues(schedule) },
      });

      return { name: config.name };
    });
  }

  async function saveAs(name: string) {
    const trimmed = name.trim();

    await write("Création impossible. Réessaie.", async schedule => {
      const repo = getConfigRepository();
      const existing = await repo.list(boardgameId);

      const taken = trimmed.toLocaleLowerCase("fr");

      // Told apart by eye on the configuration list, so not by case either.
      if (existing.some(c => c.name.trim().toLocaleLowerCase("fr") === taken)) {
        return { refused: "Une configuration porte déjà ce nom." };
      }

      // The rest of the configuration as the party was played on it: its
      // copy taken at launch, with whatever the recap adjusted — failing that,
      // what it was launched on, read again.
      const base =
        configValues ??
        (config === null
          ? buildDefaults((await repo.getTemplate(boardgameId))?.fields ?? [])
          : ((await repo.get(config.id))?.values ?? config.values));

      await repo.create({
        boardgameId,
        name: trimmed,
        values: { ...base, ...scheduleValues(schedule) },
      });

      return { name: trimmed };
    });
  }

  return {
    offer: own === null ? null : { own, configName: config?.name ?? null },
    busy,
    error,
    savedTo,
    save,
    saveAs,
    dismiss,
    clearError: () => setError(null),
  };
}
