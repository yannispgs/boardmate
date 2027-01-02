"use client";

import {
  newTeamFormat,
  type TeamFormatInput,
} from "@/lib/game/team-format-input";
import { TeamFormatCard } from "./TeamFormatCard";

const addBtn =
  "rounded-md border border-black/10 px-3 py-1 text-xs font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5";

/**
 * The team formats a box allows (4 players in 2 teams of 2, 4 to 12 in two
 * uneven teams…): one card per format.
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
  return (
    <div className="flex flex-col gap-3 pl-6">
      {formats.map((format, i) => (
        <TeamFormatCard
          key={format.id}
          format={format}
          fieldClass={fieldClass}
          onChange={patch =>
            onChange(
              formats.map((f, idx) => (idx === i ? { ...f, ...patch } : f)),
            )
          }
          onRemove={() => onChange(formats.filter((_, idx) => idx !== i))}
        />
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
