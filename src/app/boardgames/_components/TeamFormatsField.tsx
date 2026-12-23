"use client";

import { newEditorKey } from "@/lib/game/editor-key";
import { repeatedPlayerCount } from "@/lib/game/team-mode";

/** One team format as typed: strings, so a half-typed number is not rewritten. */
export interface TeamFormatInput {
  /** The row's own key in the editor, never saved. */
  id: string;
  players: string;
  teams: string;
  alternateSeats: boolean;
}

/** A blank format row, with a key of its own. */
export function newTeamFormat(): TeamFormatInput {
  return { id: newEditorKey(), players: "", teams: "2", alternateSeats: false };
}

const TEAM_FORMAT_ERROR =
  "Les équipes doivent être de même taille (au moins 2).";

/** Whole numbers only; at least two teams of at least two players, all the same size. */
function isValidTeamFormat(f: TeamFormatInput): boolean {
  const players = Number(f.players);
  const teams = Number(f.teams);

  return (
    f.players.trim() !== "" &&
    f.teams.trim() !== "" &&
    Number.isInteger(players) &&
    Number.isInteger(teams) &&
    teams >= 2 &&
    players >= teams * 2 &&
    players % teams === 0
  );
}

/**
 * What keeps the formats from being saved, or null: a format whose teams are
 * not of one size, then two formats for the same player count — the game
 * would only ever offer the first.
 */
export function teamFormatsError(
  formats: readonly TeamFormatInput[],
): string | null {
  if (!formats.every(isValidTeamFormat)) {
    return TEAM_FORMAT_ERROR;
  }

  const repeated = repeatedPlayerCount(formats.map(f => Number(f.players)));

  return repeated === null
    ? null
    : `Un seul format par nombre de joueurs : il y en a deux pour ${repeated} joueurs.`;
}

const removeBtn =
  "shrink-0 rounded-md border border-black/10 px-2 py-1 text-xs text-zinc-500 transition hover:border-red-400 hover:text-red-600 dark:border-white/15";
const addBtn =
  "rounded-md border border-black/10 px-3 py-1 text-xs font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5";

/**
 * The team formats a box allows (4 players in 2 teams of 2…): one row per
 * format, with whether team-mates sit alternately around the table.
 */
export function TeamFormatsField({
  formats,
  fieldClass,
  onChange,
}: Readonly<{
  formats: readonly TeamFormatInput[];
  fieldClass: string;
  onChange: (formats: TeamFormatInput[]) => void;
}>) {
  function replace(i: number, patch: Partial<TeamFormatInput>) {
    onChange(formats.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
  }

  return (
    <div className="flex flex-col gap-3 pl-6">
      {formats.map((f, i) => (
        <div key={f.id} className="flex flex-col gap-2">
          <div className="flex items-end gap-3">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-zinc-500">
              <span>Joueurs</span>
              <input
                type="number"
                min={2}
                value={f.players}
                onChange={e => replace(i, { players: e.target.value })}
                className={`${fieldClass} w-full min-w-0`}
              />
            </label>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-zinc-500">
              <span>Équipes</span>
              <input
                type="number"
                min={2}
                value={f.teams}
                onChange={e => replace(i, { teams: e.target.value })}
                className={`${fieldClass} w-full min-w-0`}
              />
            </label>
            <button
              type="button"
              onClick={() => onChange(formats.filter((_, idx) => idx !== i))}
              aria-label="Supprimer ce format"
              className={`${removeBtn} mb-2`}
            >
              Suppr.
            </button>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.alternateSeats}
              onChange={e => replace(i, { alternateSeats: e.target.checked })}
            />
            <span>Coéquipiers en alternance autour de la table</span>
          </label>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...formats, newTeamFormat()])}
        className={`${addBtn} self-start`}
      >
        + Format
      </button>
    </div>
  );
}
