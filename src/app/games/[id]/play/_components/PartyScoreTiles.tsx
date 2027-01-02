"use client";

import type { GameStatsRecord, PopulatedGame } from "@/lib/domain";
import { partyIdentityOf } from "@/lib/game/comparable-parties";
import { NUMBER_STYLE } from "@/lib/game/figure-standing";
import { SCORE_LABELS } from "@/lib/game/party-labels";
import { partyScoreMeasures } from "@/lib/game/party-scores";
import { MeasureTile } from "./MeasureTile";

/**
 * « Les scores »: how low, how high and how spread the table scored tonight,
 * against its earlier parties — an evening played between 3 and 45 points is
 * not one played between 60 and 180.
 */
export function PartyScoreTiles({
  game,
  records,
}: Readonly<{
  game: PopulatedGame;
  /** The finished parties the screen has loaded; empty until they arrive. */
  records: readonly GameStatsRecord[];
}>) {
  const basket = partyIdentityOf(game).atTableSize
    ? "Sont comparées les parties de ce jeu au même nombre de joueurs"
    : "Sont comparées toutes les parties de ce jeu, quel que soit le nombre de joueurs";
  const hint = (
    <>
      <p>
        {basket}, avec les mêmes extensions. Les parties saisies après coup
        comptent aussi.
      </p>
      <p>
        Sous chaque chiffre&nbsp;: l&apos;écart à leur moyenne, le rang de la
        partie et une barre qui la situe parmi elles.
      </p>
    </>
  );

  return (
    <div data-testid="party-scores" className="flex flex-col gap-3">
      <h3 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
        Les scores
      </h3>
      <div className="grid grid-cols-2 gap-2">
        {partyScoreMeasures(game, records).map((m, index) => (
          <MeasureTile
            key={m.key}
            measure={m}
            label={SCORE_LABELS[m.key]}
            value={NUMBER_STYLE.format(m.value)}
            // One tip for the four: they are read on the same parties.
            hint={index === 0 ? hint : undefined}
          />
        ))}
      </div>
    </div>
  );
}
