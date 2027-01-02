import type { DrawChoice } from "@/lib/game/milestones";

import { DrawChoiceCard } from "./DrawChoiceCard";

/** Every milestone a party could draw, by name (see `drawChoices`). */
export function DrawChoiceCardList({
  choices,
  disabled,
  onToggle,
}: Readonly<{
  choices: DrawChoice[];
  disabled: boolean;
  onToggle: (key: string, drawn: boolean) => void;
}>) {
  return (
    <ul className="flex flex-col">
      {choices.map(choice => (
        <DrawChoiceCard
          key={choice.key}
          choice={choice}
          disabled={disabled}
          onToggle={drawn => onToggle(choice.key, drawn)}
        />
      ))}
    </ul>
  );
}
