"use client";

import {
  type TeamFormatInput,
  withUnevenTeams,
} from "@/lib/game/team-format-input";
import { CheckboxRow } from "./CheckboxRow";

const removeBtn =
  "shrink-0 rounded-md border border-black/10 px-2 py-1 text-xs text-zinc-500 transition hover:border-red-400 hover:text-red-600 dark:border-white/15";

/** A number of a format, typed: one of the columns of its first line. */
function CountBox({
  label,
  value,
  placeholder,
  fieldClass,
  onChange,
}: Readonly<{
  label: string;
  value: string;
  placeholder?: string;
  fieldClass: string;
  onChange: (value: string) => void;
}>) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-zinc-500">
      <span>{label}</span>
      <input
        type="number"
        min={2}
        value={value}
        placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className={`${fieldClass} w-full min-w-0`}
      />
    </label>
  );
}

/**
 * One team format being edited: the player counts it holds at, how many teams
 * they split into, and what sets those teams apart — uneven, seated turn about
 * (never both), or the only way the game is played there.
 */
export function TeamFormatCard({
  format,
  fieldClass,
  onChange,
  onRemove,
}: Readonly<{
  format: TeamFormatInput;
  fieldClass: string;
  onChange: (patch: Partial<TeamFormatInput>) => void;
  onRemove: () => void;
}>) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-3">
        <CountBox
          label="Joueurs"
          value={format.players}
          fieldClass={fieldClass}
          onChange={players => onChange({ players })}
        />
        <CountBox
          label="Jusqu'à"
          value={format.maxPlayers}
          placeholder={format.players}
          fieldClass={fieldClass}
          onChange={maxPlayers => onChange({ maxPlayers })}
        />
        <CountBox
          label="Équipes"
          value={format.teams}
          fieldClass={fieldClass}
          onChange={teams => onChange({ teams })}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label="Supprimer ce format"
          className={`${removeBtn} mb-2`}
        >
          Suppr.
        </button>
      </div>
      <CheckboxRow
        checked={format.uneven}
        onChange={uneven => onChange(withUnevenTeams(uneven))}
      >
        <span>Équipes de tailles différentes (au moins 2 joueurs)</span>
      </CheckboxRow>
      {/* Uneven teams can't be seated turn about: nothing to offer. */}
      {format.uneven ? null : (
        <CheckboxRow
          checked={format.alternateSeats}
          onChange={alternateSeats => onChange({ alternateSeats })}
        >
          <span>Coéquipiers en alternance autour de la table</span>
        </CheckboxRow>
      )}
      <CheckboxRow
        checked={format.teamsOnly}
        onChange={teamsOnly => onChange({ teamsOnly })}
      >
        <span>Toujours par équipes, jamais chacun pour soi</span>
      </CheckboxRow>
    </div>
  );
}
