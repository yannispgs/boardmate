"use client";

import { useState } from "react";
import { DraftNotice } from "@/components/DraftNotice";
import type { EndCampsSpec, PlayerId } from "@/lib/domain";
import {
  BLANK_CAMPS,
  type CampsEntry,
  type CampsResult,
  readCamps,
} from "@/lib/game/end-camps";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { playerFields, playerMap, playerValues } from "@/lib/ui/count-draft";
import { z } from "@/lib/zod";
import { CampsChoice } from "../../../_components/CampsChoice";
import { CancelLink } from "./CancelLink";
import { EndGameButton } from "./EndGameButton";

/**
 * End-of-game control for a game won by a camp: which one, then how it ended
 * for each player. Ends once everybody has a fate the winning camp allows.
 */
export function CampsEnd({
  draftForm,
  spec,
  players,
  stopped,
  onEnd,
  disabled,
  submitBlocked,
  closed,
  open,
  onOpenChange,
}: Readonly<{
  draftForm: string;
  spec: EndCampsSpec;
  players: { id: PlayerId; name: string }[];
  /** The party is already over: this only says how. */
  stopped: boolean;
  onEnd: (result: CampsResult) => void;
  disabled: boolean;
  submitBlocked: boolean;
  closed: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>) {
  const [entry, setEntry] = useState<CampsEntry>(BLANK_CAMPS);
  // The answers outlive the closing, so they are kept all along.
  const draft = useFormDraft<Record<string, string | null>>({
    form: draftForm,
    fields: {
      camp: { label: "Camp vainqueur", schema: z.string().nullable() },
      ...playerFields("fate", players, name => `Sort de ${name}`, z.string()),
    },
    value: {
      camp: entry.camp,
      ...playerValues(
        "fate",
        players,
        Object.fromEntries(players.map(p => [p.id, entry.fates[p.id] ?? ""])),
      ),
    },
    onResume: values =>
      setEntry({
        camp: values.camp,
        fates: playerMap("fate", players, values),
      }),
  });
  const result = readCamps(
    spec,
    entry,
    players.map(p => p.id),
  );

  function cancel() {
    draft.forget();
    setEntry(BLANK_CAMPS);
    onOpenChange(false);
  }

  if (!open) {
    return (
      <EndGameButton
        label={stopped ? "Désigner le camp gagnant" : undefined}
        onClick={() => onOpenChange(true)}
        disabled={closed}
      />
    );
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-black/10 p-4 dark:border-white/10">
      <DraftNotice draft={draft} />
      <CampsChoice
        spec={spec}
        players={players}
        entry={entry}
        note={result.note}
        disabled={disabled}
        onChange={setEntry}
      />
      <button
        type="button"
        disabled={disabled || submitBlocked || !result.complete}
        onClick={() => onEnd(result)}
        className="min-h-12 rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
      >
        Terminer
      </button>
      <CancelLink onClick={cancel} />
    </div>
  );
}
