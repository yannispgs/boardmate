import { InfoTip } from "@/components/InfoTip";
import { StatTile } from "@/components/StatTile";
import type { GlobalStats } from "@/lib/game/global-stats";
import type { TallyAverages } from "@/lib/game/tally-averages";

/**
 * The overall figures of a game counted manche by manche. No time anywhere:
 * such a game records no turn, so « Temps de jeu moy. » and the two tour tiles
 * would all read zero. What replaces them is the length of a party in manches
 * and how heavy a manche usually is.
 */
export function TallyOverallTiles({
  stats,
  averages,
  stageLabel,
  prize,
}: Readonly<{
  stats: GlobalStats;
  averages: TallyAverages | null;
  /** What a manche is called (« Manche », « Donne »). */
  stageLabel: string;
  /** Whether a manche's points are won (Luz) rather than picked up (Odin). */
  prize: boolean;
}>) {
  const unit = stageLabel.toLowerCase();

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <StatTile label="Parties" value={String(stats.gameCount)} accent />
      <StatTile
        label={`${stageLabel}s moy.`}
        value={averages === null ? "—" : averages.avgStages.toFixed(1)}
        info={
          <InfoTip label={`${stageLabel}s moyennes`}>
            <p>
              Nombre moyen de <strong>{unit}s</strong> par partie.
            </p>
            <p>
              Aucun tour n&apos;est chronométré dans ce jeu : il n&apos;y a donc
              pas de durée de tour à afficher.
            </p>
          </InfoTip>
        }
      />
      <StatTile
        label={`Points / ${unit}`}
        value={averages === null ? "—" : averages.avgPointsPerStage.toFixed(1)}
        info={
          <InfoTip label={`Points par ${unit}`}>
            {prize ? (
              <>
                Points marqués par <strong>toute la table</strong> sur une{" "}
                {unit}, en moyenne : paris réussis moins paris ratés.
              </>
            ) : (
              <>
                Points ramassés par <strong>toute la table</strong> sur une{" "}
                {unit}, en moyenne. Plus le chiffre est haut, plus les {unit}s
                sont douloureuses.
              </>
            )}
          </InfoTip>
        }
      />
      <StatTile
        label="Score gagnant moy."
        value={
          averages?.avgWinnerScore === null || averages === null
            ? "—"
            : averages.avgWinnerScore.toFixed(1)
        }
      />
      <StatTile
        label="Score moy."
        value={stats.avgScore === null ? "—" : stats.avgScore.toFixed(1)}
      />
    </div>
  );
}
