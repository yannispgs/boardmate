import type { ReactNode } from "react";

import { InfoTip } from "@/components/InfoTip";
import { StatTile } from "@/components/StatTile";
import type { FigureStanding } from "@/lib/game/figure-standing";
import type { PartyFigureKey } from "@/lib/game/party-figures";
import { rankText } from "@/lib/game/party-labels";
import type { ScoreFigureKey } from "@/lib/game/party-scores";

/**
 * One figure of the party, placed among the parties before it — the time
 * figures and the score figures alike.
 */
export function MeasureTile({
  measure,
  label,
  value,
  accent,
  hint,
}: Readonly<{
  measure: FigureStanding & { key: PartyFigureKey | ScoreFigureKey };
  label: string;
  /** The figure as written on screen. */
  value: string;
  accent?: boolean;
  /** What the « i » beside the label explains, when there is something to. */
  hint?: ReactNode;
}>) {
  return (
    <StatTile
      label={label}
      value={value}
      accent={accent}
      delta={measure.delta}
      rank={measure.rank === null ? null : rankText(measure.key, measure.rank)}
      gauge={measure.gauge}
      info={hint ? <InfoTip label={label}>{hint}</InfoTip> : undefined}
    />
  );
}
