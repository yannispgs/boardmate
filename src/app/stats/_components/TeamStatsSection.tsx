"use client";

import { useMemo } from "react";

import type { BoardgameId, GameStatsRecord, PlayerId } from "@/lib/domain";
import { teamLabel } from "@/lib/game/team-mode";
import { teamStatsFor } from "@/lib/game/team-stats";

import { StatsSection } from "./StatsSection";

/** « 1 victoire », « 3 victoires ». */
function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? "s" : ""}`;
}

/** Why the section has no line, said without blaming the wrong filter. */
const EMPTY_MESSAGES = {
  games: "Aucune partie en équipe pour ces jeux.",
  players: "Aucune partie en équipe pour ces joueurs.",
} as const;

const subTitle = "text-xs font-medium text-zinc-500 dark:text-zinc-400";

/**
 * « En équipe »: the parties played in teams, which count in no individual
 * stat, read on their own — each player's parties and wins (a tie between
 * teams is a win for all), the teammates who win together most, and each
 * game's best team score. Narrowed as the Joueurs tab is: the `dropped`
 * games left out, and the `picked` players (its presence filter) when there
 * are some; a podium of duos at most.
 */
export function TeamStatsSection({
  teamRecords,
  picked,
  dropped,
}: Readonly<{
  teamRecords: readonly GameStatsRecord[];
  picked: readonly PlayerId[];
  dropped: readonly BoardgameId[];
}>) {
  const { tallies, duos, scores, empty } = useMemo(
    () => teamStatsFor(teamRecords, picked, dropped),
    [teamRecords, picked, dropped],
  );

  return (
    <section aria-labelledby="team-stats">
      <StatsSection id="team-stats" title="En équipe">
        {empty === null ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 dark:text-zinc-400">
                <th scope="col" className="py-1 text-left font-medium">
                  Joueur
                </th>
                <th scope="col" className="w-20 py-1 text-right font-medium">
                  Parties
                </th>
                <th scope="col" className="w-20 py-1 text-right font-medium">
                  Victoires
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 dark:divide-white/5">
              {tallies.map(t => (
                <tr key={t.playerId}>
                  <th
                    scope="row"
                    className="truncate py-1.5 text-left font-medium"
                  >
                    {t.name}
                  </th>
                  <td className="py-1.5 text-right tabular-nums">{t.played}</td>
                  <td className="py-1.5 text-right tabular-nums">{t.won}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {EMPTY_MESSAGES[empty]}
          </p>
        )}

        {duos.length === 0 ? null : (
          <div className="flex flex-col gap-1">
            <h3 id="team-duos" className={subTitle}>
              Meilleurs duos
            </h3>
            <ol
              aria-labelledby="team-duos"
              className="flex flex-col divide-y divide-black/5 dark:divide-white/5"
            >
              {duos.map(d => (
                <li
                  key={d.members.join("|")}
                  className="flex items-baseline justify-between gap-2 py-1.5 text-sm"
                >
                  <span className="min-w-0 truncate font-medium">
                    {teamLabel(d.names)}
                  </span>
                  <span className="shrink-0 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                    {plural(d.won, "victoire")} sur {plural(d.played, "partie")}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {scores.length === 0 ? null : (
          <div className="flex flex-col gap-1">
            <h3 id="team-best-scores" className={subTitle}>
              Meilleur score d&apos;équipe
            </h3>
            <ul
              aria-labelledby="team-best-scores"
              className="flex flex-col divide-y divide-black/5 dark:divide-white/5"
            >
              {scores.map(s => (
                <li
                  key={s.boardgameId}
                  className="flex items-baseline justify-between gap-2 py-1.5 text-sm"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">
                      {s.boardgameName}
                    </span>
                    <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {teamLabel(s.record.members)}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {s.record.total} pts
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </StatsSection>
    </section>
  );
}
