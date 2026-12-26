"use client";

import { fieldClass, type SectionProps } from "./form-section";
import { NumberBox } from "./NumberBox";

/** What the box says: the game's name, its player counts, length and tags. */
export function DescriptionFields({
  form,
  onChange,
}: SectionProps<
  | "name"
  | "minPlayers"
  | "maxPlayers"
  | "recMinPlayers"
  | "recMaxPlayers"
  | "avgDurationMin"
  | "tags"
>) {
  return (
    <>
      <input
        value={form.name}
        onChange={e => onChange({ name: e.target.value })}
        placeholder="Nom du jeu"
        aria-label="Nom du jeu"
        maxLength={80}
        className={fieldClass}
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <NumberBox
          label="Joueurs min"
          min={1}
          value={form.minPlayers}
          onChange={minPlayers => onChange({ minPlayers })}
        />
        <NumberBox
          label="Joueurs max"
          min={1}
          value={form.maxPlayers}
          onChange={maxPlayers => onChange({ maxPlayers })}
        />
        <NumberBox
          label="Conseillé min"
          min={1}
          value={form.recMinPlayers}
          onChange={recMinPlayers => onChange({ recMinPlayers })}
        />
        <NumberBox
          label="Conseillé max"
          min={1}
          value={form.recMaxPlayers}
          onChange={recMaxPlayers => onChange({ recMaxPlayers })}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumberBox
          label="Durée moyenne (min)"
          min={0}
          value={form.avgDurationMin}
          onChange={avgDurationMin => onChange({ avgDurationMin })}
        />
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>Tags (séparés par des virgules)</span>
          <input
            value={form.tags}
            onChange={e => onChange({ tags: e.target.value })}
            placeholder="famille, stratégie"
            className={fieldClass}
          />
        </label>
      </div>
    </>
  );
}
