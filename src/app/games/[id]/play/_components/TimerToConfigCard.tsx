"use client";

import { useState } from "react";
import { ErrorText } from "@/components/ErrorText";
import { fieldClass } from "@/components/ui";
import { scheduleSummary } from "@/lib/game/turn-schedule";
import type { SavedTo, TimerToConfig } from "./use-timer-to-config";

const primaryClass =
  "rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60";
const secondaryClass =
  "rounded-lg border border-black/10 px-3 py-2 transition hover:bg-black/5 disabled:opacity-60 dark:border-white/15 dark:hover:bg-white/5";

/** « Rapide » in quotes, or the default configuration in words. */
function configWords(to: SavedTo): string {
  return to === "default" ? "la configuration par défaut" : `« ${to.name} »`;
}

/**
 * The end-of-party offer to keep the timer the table settled on: a line saying
 * what it was, and the answers — into the configuration the party was launched
 * on (the default one, most of the time), into a new one named here, or not at
 * all. Once taken, a line saying where it went.
 */
export function TimerToConfigCard({
  timer,
}: Readonly<{ timer: TimerToConfig }>) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  if (timer.savedTo !== null) {
    return (
      <output className="block text-sm text-emerald-700 dark:text-emerald-400">
        ✓ Minuteur enregistré dans {configWords(timer.savedTo)}.
      </output>
    );
  }

  if (timer.offer === null) {
    return null;
  }

  const { configName } = timer.offer;
  const launchedOn = configWords(
    configName === null ? "default" : { name: configName },
  );

  return (
    <section
      aria-label="Réglages du minuteur"
      className="flex max-w-sm flex-col gap-3 rounded-xl border border-black/10 px-4 py-3 text-sm dark:border-white/15"
    >
      <p>
        Le minuteur a été réglé sur{" "}
        <strong>{scheduleSummary(timer.offer.own)}</strong> pendant cette
        partie. Le garder pour {launchedOn}, ou en faire une nouvelle
        configuration ?
      </p>

      <ErrorText message={timer.error} />

      {naming ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={e => {
            e.preventDefault();
            void timer.saveAs(name);
          }}
        >
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            aria-label="Nom de la configuration"
            placeholder="Nom de la configuration"
            className={`${fieldClass} bg-transparent outline-none focus:border-indigo-500`}
          />
          <div className="flex justify-center gap-2">
            <button
              type="submit"
              disabled={timer.busy || name.trim() === ""}
              className={primaryClass}
            >
              Créer
            </button>
            <button
              type="button"
              onClick={() => {
                setNaming(false);
                timer.clearError();
              }}
              disabled={timer.busy}
              className={secondaryClass}
            >
              Retour
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => void timer.save()}
            disabled={timer.busy}
            className={primaryClass}
          >
            Garder ce réglage
          </button>
          <button
            type="button"
            onClick={() => setNaming(true)}
            disabled={timer.busy}
            className={secondaryClass}
          >
            Nouvelle configuration
          </button>
          <button
            type="button"
            onClick={timer.dismiss}
            disabled={timer.busy}
            className={secondaryClass}
          >
            Non merci
          </button>
        </div>
      )}
    </section>
  );
}
