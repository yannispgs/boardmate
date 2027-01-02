import type { ReactNode } from "react";

import type { DrawChoice } from "@/lib/game/milestones";

import { DrawChoiceCard } from "./DrawChoiceCard";

/**
 * Every milestone a party could draw, by name (see `drawChoices`). The one being
 * put right gives its place to the form.
 */
export function DrawChoiceCardList({
  choices,
  disabled,
  onToggle,
  onEdit,
  editable,
  editing,
  editor,
}: Readonly<{
  choices: DrawChoice[];
  disabled: boolean;
  onToggle: (key: string, drawn: boolean) => void;
  /** Null for somebody who may not change the list. */
  onEdit: ((key: string) => void) | null;
  /** No other form is open. */
  editable: boolean;
  /** The key of the one being put right, or null. */
  editing: string | null;
  editor: ReactNode;
}>) {
  return (
    <ul className="flex flex-col">
      {choices.map(choice =>
        choice.key === editing ? (
          <li key={choice.key} className="py-2.5">
            {editor}
          </li>
        ) : (
          <DrawChoiceCard
            key={choice.key}
            choice={choice}
            disabled={disabled}
            editable={editable}
            onToggle={drawn => onToggle(choice.key, drawn)}
            onEdit={onEdit === null ? null : () => onEdit(choice.key)}
          />
        ),
      )}
    </ul>
  );
}
