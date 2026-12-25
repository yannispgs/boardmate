import { formatDuration } from "@/lib/game/format-time";
import type { GameStats } from "@/lib/game/stats";

import { HighlightRow } from "./HighlightRow";

interface Highlight {
  key: string;
  icon: string;
  label: string;
  value: string;
  detail: string;
  alert?: boolean;
}

/**
 * The two records a game may leave behind — the longest turn and the player
 * who ran over the clock the most. Each only shows up when it happened: a game
 * nobody ran over in says nothing about overtime. The pauses are recorded but
 * shown nowhere.
 */
export function GameHighlights({ stats }: Readonly<{ stats: GameStats }>) {
  const highlights: Highlight[] = [];

  if (stats.longestTurn) {
    highlights.push({
      key: "longest",
      icon: "⏳",
      label: "Tour le plus long",
      value: formatDuration(stats.longestTurn.durationS),
      detail: `${stats.longestTurn.name}, tour ${stats.longestTurn.round}`,
    });
  }

  if (stats.mostOvertime) {
    highlights.push({
      key: "overtime",
      icon: "⏱️",
      label: "Le plus en dépassement",
      value: formatDuration(stats.mostOvertime.overtimeS),
      detail: stats.mostOvertime.name,
      alert: true,
    });
  }

  return (
    <>
      {highlights.map(highlight => (
        <HighlightRow
          key={highlight.key}
          icon={highlight.icon}
          label={highlight.label}
          value={highlight.value}
          detail={highlight.detail}
          alert={highlight.alert}
        />
      ))}
    </>
  );
}
