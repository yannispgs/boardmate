"use client";

import { type FormEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ErrorText } from "@/components/ErrorText";
import {
  CheckIcon,
  CloseIcon,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  TrashIcon,
} from "@/components/icons";
import { dangerIconButtonClass, iconButtonClass } from "@/components/ui";
import type { Player } from "@/lib/domain";
import { nameInputClass } from "./player-name";

/**
 * A single player row: name + rename + deactivate/reactivate toggle + delete.
 * Whether it's an active or deactivated player is just the `dimmed` +
 * `actionLabel` inputs (eye-off to deactivate, eye to reactivate).
 *
 * Renaming happens in place: the name turns into its own field, kept or
 * dropped from the two buttons beside it (or Enter / Escape). Every party,
 * record and statistic follows, since they point at the player, not his name.
 *
 * An omitted handler draws no button: the account holds no permission for that
 * write, and offering it would only earn a refusal from the database.
 */
export function PlayerCard({
  player,
  onToggle,
  onDelete,
  onRename,
  actionLabel,
  dimmed = false,
}: Readonly<{
  player: Player;
  onToggle?: (player: Player) => void;
  onDelete?: (player: Player) => void;
  /** Resolves to what is wrong with the new name, or null once it is saved. */
  onRename?: (player: Player, name: string) => Promise<string | null>;
  actionLabel: string;
  dimmed?: boolean;
}>) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // The field is drawn and focused within the tap itself: iOS opens the
  // keyboard only for a focus the user's gesture made. The name comes
  // selected, so typing replaces it.
  function startEditing() {
    flushSync(() => setDraft(player.name));
    field.current?.select();
  }

  function stopEditing() {
    setDraft(null);
    setError(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (onRename === undefined || draft === null) {
      return;
    }

    setSaving(true);
    const refused = await onRename(player, draft);
    setSaving(false);

    if (refused === null) {
      stopEditing();
    } else {
      setError(refused);
    }
  }

  if (draft !== null) {
    return (
      <li className="rounded-xl border border-black/10 bg-white px-4 py-3 dark:border-white/10 dark:bg-zinc-900">
        <form onSubmit={save} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <input
              ref={field}
              value={draft}
              onChange={e => {
                setDraft(e.target.value);
                setError(null);
              }}
              onKeyDown={e => {
                if (e.key === "Escape") {
                  stopEditing();
                }
              }}
              aria-label={`Nouveau nom de ${player.name}`}
              aria-invalid={error ? true : undefined}
              maxLength={20}
              className={`min-w-0 flex-1 ${nameInputClass(error !== null)}`}
            />
            <button
              type="submit"
              disabled={saving || draft.trim() === ""}
              aria-label="Enregistrer le nom"
              title="Enregistrer"
              className={iconButtonClass}
            >
              <CheckIcon />
            </button>
            <button
              type="button"
              onClick={stopEditing}
              aria-label="Annuler le renommage"
              title="Annuler"
              className={iconButtonClass}
            >
              <CloseIcon />
            </button>
          </div>
          <ErrorText message={error} />
        </form>
      </li>
    );
  }

  return (
    <li
      className={`flex items-center justify-between gap-2 rounded-xl border border-black/10 bg-white px-4 py-3 dark:border-white/10 dark:bg-zinc-900 ${
        dimmed ? "opacity-60" : ""
      }`}
    >
      <span className="min-w-0 flex-1 truncate font-medium">{player.name}</span>
      {onRename === undefined ? null : (
        <button
          type="button"
          onClick={startEditing}
          aria-label={`Renommer ${player.name}`}
          title="Renommer"
          className={iconButtonClass}
        >
          <PencilIcon />
        </button>
      )}
      {onToggle === undefined ? null : (
        <button
          type="button"
          onClick={() => onToggle(player)}
          aria-label={`${actionLabel} ${player.name}`}
          title={actionLabel}
          className={iconButtonClass}
        >
          {dimmed ? <EyeIcon /> : <EyeOffIcon />}
        </button>
      )}
      {onDelete === undefined ? null : (
        <button
          type="button"
          onClick={() => onDelete(player)}
          aria-label={`Supprimer ${player.name}`}
          title="Supprimer"
          className={dangerIconButtonClass}
        >
          <TrashIcon />
        </button>
      )}
    </li>
  );
}
