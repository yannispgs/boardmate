import type { ZeroFinishStat } from "@/lib/game/zero-finishes";
import { StatsSection } from "./StatsSection";
import {
  type WorstScoreGameView,
  WorstScoreSection,
} from "./WorstScoreSection";
import { ZeroFinishCardList } from "./ZeroFinishCardList";

/**
 * What a game like Papayoo has to show and no other does: the totals nobody
 * wants back, read against the size of the table, and who gets away clean.
 *
 * The two answer to different rules — a worst total is a story wherever the
 * small score wins, while finishing at nothing only means something where the
 * points are one pile the table shares out — so each appears on its own.
 */
export function SharedPileSections({
  worst,
  zeroes,
}: Readonly<{
  worst: WorstScoreGameView | null;
  zeroes: ZeroFinishStat[];
}>) {
  return (
    <>
      {worst === null ? null : <WorstScoreSection games={[worst]} />}

      {zeroes.length > 0 ? (
        <StatsSection title="Qui finit le plus souvent à 0">
          <ZeroFinishCardList stats={zeroes} />
        </StatsSection>
      ) : null}
    </>
  );
}
