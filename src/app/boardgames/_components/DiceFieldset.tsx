"use client";

import { CheckboxRow } from "./CheckboxRow";
import type { SectionProps } from "./form-section";
import { NumberBox } from "./NumberBox";

/** Whether the play screen tracks dice rolls, and which dice (Catan's 2×d6). */
export function DiceFieldset({
  form,
  onChange,
}: SectionProps<"diceTracked" | "diceCount" | "diceSides">) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-black/10 p-3 dark:border-white/10">
      <legend className="px-1 text-xs text-zinc-500">Dés</legend>
      <CheckboxRow
        checked={form.diceTracked}
        onChange={diceTracked => onChange({ diceTracked })}
      >
        <span>Suivre les lancers de dés</span>
      </CheckboxRow>
      {form.diceTracked ? (
        <div className="grid grid-cols-2 gap-3">
          <NumberBox
            label="Nombre de dés"
            min={1}
            value={form.diceCount}
            onChange={diceCount => onChange({ diceCount })}
          />
          <NumberBox
            label="Faces par dé"
            min={2}
            value={form.diceSides}
            onChange={diceSides => onChange({ diceSides })}
          />
        </div>
      ) : null}
    </fieldset>
  );
}
