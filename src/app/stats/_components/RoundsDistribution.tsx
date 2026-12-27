import { InfoTip } from "@/components/InfoTip";
import { StatsSection } from "./StatsSection";
import { ValueDistribution } from "./ValueDistribution";

/**
 * How many laps a raced game took to finish, party by party — the figure that
 * counts where everyone stops at the same score.
 */
export function RoundsDistribution({ rounds }: Readonly<{ rounds: number[] }>) {
  return (
    <StatsSection
      title={
        <>
          Répartition du nombre de tours
          <InfoTip label="Répartition du nombre de tours">
            <p>
              Combien de <strong>tours de table</strong> il a fallu pour
              qu&apos;une partie aille au bout — le chiffre qui compte sur un
              jeu où tout le monde s&apos;arrête au même score.
            </p>
            <p>
              Les parties <strong>saisies après coup</strong> n&apos;y sont pas
              : aucun tour n&apos;y a été enregistré, donc leur durée n&apos;a
              jamais été jouée.
            </p>
          </InfoTip>
        </>
      }
    >
      <ValueDistribution
        values={rounds}
        unit={{ noun: "partie", scale: "tours" }}
      />
    </StatsSection>
  );
}
