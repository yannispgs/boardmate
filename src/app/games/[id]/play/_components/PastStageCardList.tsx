"use client";

import { useEffect, useRef, useState } from "react";

import { ChevronRightIcon } from "@/components/icons";
import type { PlayerId } from "@/lib/domain";
import type { ClosedStage } from "@/lib/game/stage-tally";

import { PastStageCard } from "./PastStageCard";

/**
 * The manches already behind the table, folded away. Correcting one is rare and
 * the standings above are what the game is played on, so this stays shut until
 * somebody goes looking for the manche he mis-heard.
 */
export function PastStageCardList({
  closed,
  stageLabel,
  players,
  disabled,
  open = false,
  pointed = 0,
  onEdit,
}: Readonly<{
  closed: ClosedStage[];
  /** What the box calls a stage (« Manche »). */
  stageLabel: string;
  players: Array<{ id: PlayerId; name: string }>;
  disabled: boolean;
  /** Unfolded from the start, where correcting a manche is the whole point. */
  open?: boolean;
  /**
   * Bumped each time somebody taps the sheet's read-only goal line: the list
   * unfolds, comes into view and lights up, since that line is corrected here.
   */
  pointed?: number;
  onEdit: (stage: number) => void;
}>) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    const details = ref.current;

    if (pointed === 0 || details === null) {
      return;
    }

    details.open = true;
    details.scrollIntoView({ behavior: "smooth", block: "center" });
    setLit(true);

    const timer = setTimeout(() => setLit(false), 1500);

    return () => clearTimeout(timer);
  }, [pointed]);

  if (closed.length === 0) {
    return null;
  }

  return (
    <details
      ref={ref}
      open={open}
      data-lit={lit || undefined}
      className={`group flex flex-col gap-2 rounded-lg transition-shadow duration-500 ${lit ? "ring-2 ring-indigo-500 ring-offset-4 dark:ring-offset-zinc-900" : ""}`}
    >
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-zinc-400">
        <ChevronRightIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
        Corriger une {stageLabel.toLowerCase()}
      </summary>

      <div className="mt-2 flex flex-col gap-2">
        {closed.map(stage => (
          <PastStageCard
            key={stage.stage}
            closed={stage}
            stageLabel={stageLabel}
            players={players}
            disabled={disabled}
            onEdit={() => onEdit(stage.stage)}
          />
        ))}
      </div>
    </details>
  );
}
