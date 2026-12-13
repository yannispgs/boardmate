"use client";

import { useState } from "react";

import { chipClass, roseOutlineButtonClass } from "@/components/ui";
import { BLOCK_DURATIONS, type BlockDuration } from "@/lib/domain";

/**
 * « Bloquer le compte… » / « Bloquer l'IP… »: the button unfolds the durations
 * offered (the only ones the database takes), and picking one hands it on.
 */
export function BlockChooser({
  label,
  onChoose,
}: Readonly<{ label: string; onChoose: (duration: BlockDuration) => void }>) {
  const [choosing, setChoosing] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={choosing}
        onClick={() => setChoosing(open => !open)}
        className={`${roseOutlineButtonClass} self-start px-3 py-1.5`}
      >
        {label}
      </button>
      {choosing ? (
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="mb-1 text-xs text-zinc-500 dark:text-zinc-400">
            Bloquer pendant
          </legend>
          {BLOCK_DURATIONS.map(({ value, label: durationLabel }) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setChoosing(false);
                onChoose(value);
              }}
              className={chipClass(false)}
            >
              {durationLabel}
            </button>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
}
