import type { DrawChoice } from "@/lib/game/milestones";
import { pointsText } from "./points-text";

/** One milestone of the list: ticked when this party plays with it. */
export function DrawChoiceCard({
  choice,
  disabled,
  onToggle,
}: Readonly<{
  choice: DrawChoice;
  disabled: boolean;
  onToggle: (drawn: boolean) => void;
}>) {
  const closed = disabled || !choice.open;

  return (
    <li className="border-b border-black/5 last:border-0 dark:border-white/10">
      <label
        className={`flex items-start gap-3 py-2.5 ${choice.open ? "" : "opacity-50"}`}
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
    </li>
  );
}
