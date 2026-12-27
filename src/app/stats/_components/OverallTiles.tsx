import { InfoTip } from "@/components/InfoTip";
import { StatTile } from "@/components/StatTile";
import { formatDuration } from "@/lib/game/format-time";
import type { GlobalStats } from "@/lib/game/global-stats";

/** The overall figures of the selected game, over the parties in scope. */
export function OverallTiles({
  stats,
  scored,
}: Readonly<{ stats: GlobalStats; scored: boolean }>) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <StatTile label="Parties" value={String(stats.gameCount)} accent />
      <StatTile
        label="Temps de jeu moy."
        value={formatDuration(stats.avgActiveS)}
      />
      <StatTile
        label="Tours moy."
        value={stats.avgRounds.toFixed(1)}
        info={
          <InfoTip label="Tours moyens">
            <p>
              Nombre moyen de <strong>tours de table</strong> par partie (un
              tour = tout le monde a joué une fois).
            </p>
            <p>À ne pas confondre avec « Tour moy. », qui est une durée.</p>
          </InfoTip>
        }
      />
      <StatTile
        label="Tour moy."
        value={formatDuration(stats.avgTurnS)}
        info={
          <InfoTip label="Tour moyen">
            <p>
              <strong>Durée moyenne d&apos;un seul tour</strong> de joueur.
            </p>
            <p>
              À ne pas confondre avec « Tours moy. », qui compte les tours de
              table.
            </p>
          </InfoTip>
        }
      />
      {scored ? (
        <StatTile
          label="Score moy."
          value={stats.avgScore === null ? "—" : stats.avgScore.toFixed(1)}
        />
      ) : null}
    </div>
  );
}
