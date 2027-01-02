import { InfoTip } from "@/components/InfoTip";
import type { VersusRecord } from "@/lib/game/global-stats";

/**
 * Why a player's general win rate doesn't match the parties and wins beside
 * it: the cooperative games are in those two counts, not in the rate.
 */
export function VersusRateInfo({ versus }: Readonly<{ versus: VersusRecord }>) {
  const games = `${versus.games} partie${versus.games > 1 ? "s" : ""}`;
  const wins =
    versus.wins === 0
      ? "aucune gagnée"
      : `${versus.wins} gagnée${versus.wins > 1 ? "s" : ""}`;

  return (
    <InfoTip label="À propos du taux de victoire">
      <p>
        Les parties coopératives n&apos;entrent pas dans ce taux&nbsp;: toute la
        table y gagne ou y perd ensemble.
      </p>
      <p>
        {versus.games === 0
          ? "Toutes les parties affichées ici sont coopératives."
          : `Il porte ici sur ${games}, dont ${wins}.`}
      </p>
    </InfoTip>
  );
}
