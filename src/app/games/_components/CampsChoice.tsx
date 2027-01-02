"use client";

import type { EndCampsSpec, PlayerId } from "@/lib/domain";
import { type CampsEntry, offeredFates, withCamp } from "@/lib/game/end-camps";
import { choiceButtonClass } from "./choice-button-class";
import { FateCardList } from "./FateCardList";

/**
 * Which camp won, then how it ended for each player — the second asked once the
 * first is answered, since the winning camp says which fates are possible.
 * Shared by the end of a party and by one entered after the fact.
 */
export function CampsChoice({
  spec,
  players,
  entry,
  note,
  disabled,
  onChange,
}: Readonly<{
  spec: EndCampsSpec;
  players: ReadonlyArray<{ id: PlayerId; name: string }>;
  entry: CampsEntry;
  /** What `readCamps` has to say of a winning camp left empty. */
  note: string | null;
  disabled: boolean;
  onChange: (entry: CampsEntry) => void;
}>) {
  const fates = offeredFates(spec, entry.camp);
  const hint = spec.camps.find(c => c.key === entry.camp)?.hint;

  return (
    <div className="flex flex-col gap-3 text-left">
      <p className="text-sm font-semibold">Quel camp a gagné ?</p>
      <div className="flex gap-2">
        {spec.camps.map(camp => {
          const won = entry.camp === camp.key;

          return (
            <button
              key={camp.key}
              type="button"
              aria-pressed={won}
              disabled={disabled}
              onClick={() => onChange(withCamp(spec, entry, camp.key))}
              className={choiceButtonClass(won, true)}
            >
              {camp.label}
            </button>
          );
        })}
      </div>

      {hint === undefined ? null : (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{hint}</p>
      )}

      {fates.length > 0 ? (
        <FateCardList
          players={players}
          fates={fates}
          camp={entry.camp}
          chosen={entry.fates}
          disabled={disabled}
          onPick={(id, fate) =>
            onChange({ ...entry, fates: { ...entry.fates, [id]: fate } })
          }
        />
      ) : null}

      {note === null ? null : (
        <p className="text-sm text-amber-700 dark:text-amber-400">{note}</p>
      )}
    </div>
  );
}
