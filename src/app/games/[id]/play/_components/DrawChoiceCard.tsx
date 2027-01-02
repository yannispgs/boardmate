import { PencilIcon } from "@/components/icons";
import { iconButtonClass } from "@/components/ui";
import type { DrawChoice } from "@/lib/game/milestones";
import { pointsText } from "./points-text";

/** One milestone of the list: ticked when this party plays with it. */
export function DrawChoiceCard({
  choice,
  disabled,
  editable,
  onToggle,
  onEdit,
}: Readonly<{
  choice: DrawChoice;
  disabled: boolean;
  /** No form is open yet: the pencil may open this one's. */
  editable: boolean;
  onToggle: (drawn: boolean) => void;
  /** Null for somebody who may not change the list. */
  onEdit: (() => void) | null;
}>) {
  const closed = disabled || !choice.open;

  return (
    <li className="flex items-start gap-2 border-b border-black/5 last:border-0 dark:border-white/10">
      <label
        className={`flex min-w-0 flex-1 items-start gap-3 py-2.5 ${choice.open ? "" : "opacity-50"}`}
      >
        <input
          type="checkbox"
          checked={choice.picked}
          disabled={closed}
          onChange={e => onToggle(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-600"
        />

        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium break-words">{choice.label}</span>

          {choice.hint === "" ? null : (
            <span className="text-xs break-words text-zinc-500 dark:text-zinc-400">
              {choice.hint}
            </span>
          )}

          {choice.claimed ? (
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Déjà attribué
            </span>
          ) : null}
        </span>

        <span className="shrink-0 text-sm tabular-nums text-zinc-500 dark:text-zinc-400">
          {pointsText(choice.points)}
        </span>
      </label>

      {onEdit === null ? null : (
        <button
          type="button"
          onClick={onEdit}
          disabled={disabled || !editable}
          aria-label={`Modifier ${choice.label}`}
          className={`${iconButtonClass} my-2 disabled:opacity-40`}
        >
          <PencilIcon className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}
