import { InfoTip } from "@/components/InfoTip";
import { PhaseShareBar } from "@/components/phases/PhaseShareBar";
import { PhaseStageChart } from "@/components/phases/PhaseStageChart";
import { StatGroup, StatView } from "@/components/stats/StatGroup";
import type { PhaseFigures } from "@/lib/game/game-stats-tab";
import { PhaseTimeCardList } from "./PhaseTimeCardList";

/**
 * Where a game played in phases spends its evening, read twice: the shape of a
 * party as a whole, then what an average stage of it is made of.
 *
 * Boxed because those two readings answer different questions from the same
 * clocks, and side by side without a frame the second is easily taken for a
 * detail of the first.
 */
export function PhaseSections({
  phases,
}: Readonly<{ phases: PhaseFigures | null }>) {
  if (phases === null) {
    return null;
  }

  const stageWord = phases.stageLabel.toLowerCase();

  return (
    <StatGroup
      title={
        <>
          Temps par phase
          <InfoTip label="Temps par phase">
            <p>
              Temps passé par <strong>toute la table</strong> dans chaque phase
              — le chronomètre de la phase, pas la somme des tours.
            </p>
            <p>
              À ne pas comparer avec « Tour moy. » : un tour appartient à un
              joueur, une phase appartient à la table.
            </p>
          </InfoTip>
        </>
      }
    >
      <StatView
        title="Sur toutes les parties"
        info={
          <>
            <p>
              La part moyenne de chaque phase, puis ce qu&apos;elle coûte, sur{" "}
              <strong>toutes les parties que les filtres laissent</strong> —
              joueurs présents et période compris.
            </p>
            <p>
              Une seule barre pour toute la partie : c&apos;est la réponse à «
              où passe la soirée ? ».
            </p>
          </>
        }
      >
        <PhaseShareBar totals={phases.totals} phases={phases.specs} />
        <PhaseTimeCardList
          totals={phases.totals}
          phases={phases.specs}
          stageLabel={phases.stageLabel}
        />
      </StatView>

      {phases.stages.length > 0 ? (
        <StatView
          title={`${stageWord} par ${stageWord}`}
          info={
            <>
              <p>
                À quoi ressemble <strong>une {stageWord} moyenne</strong>, et
                non ce qu&apos;a duré celle de mardi.
              </p>
              <p>
                Entre parenthèses : le nombre de parties arrivées jusque-là.
                Chaque {stageWord} est divisée par{" "}
                <strong>les parties qui l&apos;ont atteinte</strong>, jamais par
                toutes — une partie arrêtée avant n&apos;a pas d&apos;avis sur
                ce que coûte la suivante.
              </p>
              <p>
                L&apos;échantillon s&apos;amincit donc vers la droite : une
                colonne bâtie sur une seule soirée ne dit pas une habitude.
              </p>
            </>
          }
        >
          <PhaseStageChart
            stages={phases.stages}
            phases={phases.specs}
            stageLabel={phases.stageLabel}
          />
        </StatView>
      ) : null}
    </StatGroup>
  );
}
