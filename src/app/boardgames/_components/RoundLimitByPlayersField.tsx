"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";

/**
 * The tour count for each number of players, one table at a time: a chip per
 * table the box allows, and one field under them for the chip touched. A box
 * from 1 to 6 players would otherwise lay six fields side by side, most of them
 * left empty.
 *
 * A chip with a count of its own shows it (« 3 · 9 ») and stands out; the
 * others follow the general count, given as `fallback`.
 */
/**
 * Only a whole count of at least one is saved: anything else is shown red
 * rather than passed off as set.
 */
function chipTone(typed: string): string {
  if (typed === "") {
    return "border-black/15 text-zinc-500 dark:border-white/15";
  }
  const count = Number(typed);
  if (Number.isInteger(count) && count >= 1) {
    return "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300";
  }
  return "border-red-500 text-red-600 dark:text-red-400";
}

export function RoundLimitByPlayersField({
  tables,
  values,
  fallback,
  fieldClass,
  onChange,
}: Readonly<{
  tables: readonly number[];
  /** What was typed per table, as typed. */
  values: Readonly<Record<number, string>>;
  fallback: string;
  fieldClass: string;
  onChange: (table: number, value: string) => void;
}>) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = open !== null && tables.includes(open) ? open : null;
  const input = useRef<HTMLInputElement>(null);

  // The field is drawn and focused within the tap itself: iOS opens the
  // keyboard only for a focus the user's gesture made.
  function toggle(n: number) {
    flushSync(() => setOpen(shown === n ? null : n));
    input.current?.focus();
  }

  return (
    <fieldset className="col-span-full flex flex-col gap-2 text-xs text-zinc-500">
      <legend className="mb-1">Tours selon le nombre de joueurs</legend>
      <div className="flex flex-wrap gap-1">
        {tables.map(n => {
          const own = (values[n] ?? "").trim();
          const players = n === 1 ? "1 joueur" : `${n} joueurs`;
          const tone = chipTone(own);

          return (
            <button
              key={n}
              type="button"
              onClick={() => toggle(n)}
              aria-pressed={shown === n}
              aria-label={own === "" ? players : `${players} : ${own} tours`}
              className={`min-w-8 rounded-full border px-2 py-0.5 text-sm font-medium transition ${tone} ${
                shown === n ? "ring-2 ring-indigo-500" : ""
              }`}
            >
              {own === "" ? n : `${n} · ${own}`}
            </button>
          );
        })}
      </div>
      {shown === null ? (
        <p>
          Touchez un nombre de joueurs pour lui donner son propre nombre de
          tours.
        </p>
      ) : (
        <label className="flex items-center gap-2">
          <span>{shown === 1 ? "À 1 joueur" : `À ${shown} joueurs`}</span>
          <input
            type="number"
            min={1}
            ref={input}
            value={values[shown] ?? ""}
            placeholder={fallback}
            aria-label={`Nombre de tours à ${shown} joueurs`}
            onChange={e => onChange(shown, e.target.value)}
            className={`${fieldClass} w-20`}
          />
          <span>tours</span>
          {(values[shown] ?? "").trim() === "" ? null : (
            <button
              type="button"
              onClick={() => onChange(shown, "")}
              aria-label={`Effacer le nombre de tours à ${shown} joueurs`}
              title="Effacer"
              className="rounded-full px-2 py-1 text-base text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              ✕
            </button>
          )}
        </label>
      )}
    </fieldset>
  );
}
