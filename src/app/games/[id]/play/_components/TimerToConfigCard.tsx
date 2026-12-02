"use client";

import { ErrorText } from "@/components/ErrorText";
import { scheduleSummary } from "@/lib/game/turn-schedule";
import type { TimerToConfig } from "./use-timer-to-config";

/**
 * The end-of-party offer to keep the timer the table settled on: a line saying
 * what it was, and the two answers. Once taken, a line saying where it went.
 */
export function TimerToConfigCard({
  timer,
}: Readonly<{ timer: TimerToConfig }>) {
  if (timer.savedTo !== null) {
    return (
      <p
        role="status"
        className="text-sm text-emerald-700 dark:text-emerald-400"
      >
        ✓ Minuteur enregistré dans « {timer.savedTo} ».
      </p>
    );
  }

  if (timer.offer === null) {
    return null;
  }

  return (
    <section
      aria-label="Réglages du minuteur"
      className="flex max-w-sm flex-col gap-3 rounded-xl border border-black/10 px-4 py-3 text-sm dark:border-white/15"
    >
      <p>
        Le minuteur a été réglé sur{" "}
        <strong>{scheduleSummary(timer.offer.own)}</strong> pendant cette
        partie. Le garder pour la configuration « {timer.offer.configName} » ?
      </p>

      <ErrorText message={timer.error} />

      <div className="flex justify-center gap-2">
        <button
          type="button"
          onClick={() => void timer.save()}
          disabled={timer.busy}
          className="rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          Garder ce réglage
        </button>
        <button
          type="button"
          onClick={timer.dismiss}
          disabled={timer.busy}
          className="rounded-lg border border-black/10 px-3 py-2 transition hover:bg-black/5 disabled:opacity-60 dark:border-white/15 dark:hover:bg-white/5"
        >
          Non merci
        </button>
      </div>
    </section>
  );
}
