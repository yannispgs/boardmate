import Link from "next/link";

import type { BoardgameId, GameStatsRecord } from "@/lib/domain";
import type { ScoreDirection } from "@/lib/game/scoring";
import { teamLabel } from "@/lib/game/team-mode";
import { teamIndividualRecord, teamScoreRecord } from "@/lib/game/team-stats";

/** « le 21/12/2026 », or nothing for a party with no end date. */
function onDate(endedAt: string | null): string {
  return endedAt === null
    ? ""
    : `le ${new Date(endedAt).toLocaleDateString("fr-FR")}`;
}

/** The two marks' names: « plus grand » where the highest wins, else « meilleur ». */
function recordLabels(direction: ScoreDirection): {
  team: string;
  individual: string;
} {
  if (direction === "lowest") {
    return {
      team: "Meilleur score d'équipe",
      individual: "Meilleur score individuel en équipe",
    };
  }

  return {
    team: "Plus grand score d'équipe",
    individual: "Plus grand score individuel en équipe",
  };
}

/**
 * The « En équipe » rubric of a game's records: its parties in teams count in
 * no individual mark, so they hold two of their own — the best team total and
 * the best single score made in a team. Nothing at all when the game has never
 * been played in teams.
 */
export function TeamRecords({
  boardgameId,
  direction,
  teamRecords,
}: Readonly<{
  boardgameId: BoardgameId;
  /** Which end of the scores wins: the records follow it. */
  direction: ScoreDirection;
  teamRecords: readonly GameStatsRecord[];
}>) {
  const team = teamScoreRecord(teamRecords, boardgameId, direction);
  const individual = teamIndividualRecord(teamRecords, boardgameId, direction);
  const labels = recordLabels(direction);

  if (team === null && individual === null) {
    return null;
  }

  return (
    <section aria-labelledby="team-records" className="flex flex-col gap-2">
      <h2
        id="team-records"
        className="text-sm font-medium text-zinc-500 dark:text-zinc-400"
      >
        En équipe
      </h2>
      <ul className="flex flex-col divide-y divide-black/15 dark:divide-white/15">
        {team === null ? null : (
          <TeamRecordLine
            label={labels.team}
            holder={teamLabel(team.members)}
            detail={onDate(team.endedAt)}
            value={team.total}
            gameId={team.gameId}
          />
        )}
        {individual === null ? null : (
          <TeamRecordLine
            label={labels.individual}
            holder={individual.player}
            detail={[`avec ${individual.teammates}`, onDate(individual.endedAt)]
              .filter(Boolean)
              .join(", ")}
            value={individual.score}
            gameId={individual.gameId}
          />
        )}
      </ul>
    </section>
  );
}

function TeamRecordLine({
  label,
  holder,
  detail,
  value,
  gameId,
}: Readonly<{
  label: string;
  holder: string;
  detail: string;
  value: number;
  gameId: string;
}>) {
  return (
    <li>
      <Link
        href={`/games/${gameId}/play`}
        className="flex items-baseline gap-2 rounded-lg px-2 py-2 transition hover:bg-black/5 dark:hover:bg-white/5"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {label}
          </span>
          <span className="truncate text-sm font-medium">{holder}</span>
          {detail === "" ? null : (
            <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">
              {detail}
            </span>
          )}
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums">
          {value} pts
        </span>
      </Link>
    </li>
  );
}
