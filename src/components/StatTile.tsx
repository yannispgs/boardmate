import type { ReactNode } from "react";

import type { Gauge } from "@/lib/game/party-gauge";
import type { DeltaDirection, StatDelta } from "@/lib/game/stat-delta";
import { GaugeBar } from "./stats/GaugeBar";

/** How a gap to the reference is drawn: arrow + tint, above / below / level. */
const DELTA: Record<DeltaDirection, { arrow: string; className: string }> = {
  above: { arrow: "▲", className: "text-indigo-600 dark:text-indigo-400" },
  below: { arrow: "▼", className: "text-teal-600 dark:text-teal-400" },
  level: { arrow: "", className: "text-zinc-500 dark:text-zinc-400" },
};

/**
 * A labelled value in a stats summary grid: a large value with a small caption
 * beneath, optionally tinted to stand out (e.g. a headline figure). Shared by
 * the end-of-game panel, the live panel, and the global stats page. Pass `info`
 * (an {@link InfoTip}) to append a tappable explanation next to the label,
 * `delta` to read the value against a reference (`deltaLabel` names it), `rank`
 * to say its place among past parties in words, and `gauge` to draw that place.
 *
 * A tile may carry all three (owner, 2027-01-02): the gap says by how much, the
 * rank how rare it is, the bar where the others sit.
 */
export function StatTile({
  label,
  value,
  accent = false,
  info,
  delta,
  deltaLabel = "moy.",
  rank,
  gauge,
}: Readonly<{
  label: string;
  value: string;
  accent?: boolean;
  info?: ReactNode;
  /** The gap to the reference, or null when there is nothing to compare with. */
  delta?: StatDelta | null;
  /** What the gap is measured against, spelled out under the value. */
  deltaLabel?: string;
  /** The value's rank among the past parties, already in words. */
  rank?: string | null;
  /** Where the value sits among the past parties, or null when it can't be placed. */
  gauge?: Gauge | null;
}>) {
  return (
    <div
      className={`flex flex-col gap-0.5 rounded-xl border p-3 ${
        accent
          ? "border-indigo-500/30 bg-indigo-500/5"
          : "border-black/10 dark:border-white/10"
      }`}
    >
      <span
        className={`text-lg font-semibold tabular-nums ${
          accent ? "text-indigo-600 dark:text-indigo-400" : ""
        }`}
      >
        {value}
      </span>
      <span className="flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
        {label}
        {info}
      </span>
      {delta ? (
        <span
          className={`text-xs tabular-nums ${DELTA[delta.direction].className}`}
        >
          {DELTA[delta.direction].arrow} {delta.text} / {deltaLabel}
        </span>
      ) : null}
      {rank ? (
        <span className="text-xs text-zinc-500 dark:text-zinc-400">{rank}</span>
      ) : null}
      {gauge ? <GaugeBar gauge={gauge} /> : null}
    </div>
  );
}
