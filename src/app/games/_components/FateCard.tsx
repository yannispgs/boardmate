"use client";

import type { EndFate } from "@/lib/domain";
import { choiceButtonClass } from "./choice-button-class";

/** One player's fate, picked among those the winning camp allows. */
export function FateCard({
  name,
  fates,
  camp,
  chosen,
  disabled,
  onPick,
}: Readonly<{
  name: string;
  fates: EndFate[];
  camp: string | null;
  chosen: string | undefined;
  disabled: boolean;
  onPick: (fate: string) => void;
}>) {
  const won = fates.some(f => f.key === chosen && f.camp === camp);

  return (
    <fieldset
      aria-label={`Sort de ${name}`}
      className="flex min-w-0 flex-col gap-1"
    >
      <span className="truncate text-sm font-medium">
        {won ? "🏆 " : ""}
        {name}
      </span>
      <div className="flex gap-2">
        {fates.map(fate => (
          <button
            key={fate.key}
            type="button"
            aria-pressed={fate.key === chosen}
            disabled={disabled}
            onClick={() => onPick(fate.key)}
            className={choiceButtonClass(
              fate.key === chosen,
              fate.camp === camp,
            )}
          >
            {fate.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
