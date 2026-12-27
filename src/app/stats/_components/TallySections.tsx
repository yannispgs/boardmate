import type { TallyFigures } from "@/lib/game/game-stats-tab";
import { BetSections } from "./BetSections";
import { LadderProgressChart } from "./LadderProgressChart";
import { RungEffortChart } from "./RungEffortChart";
import { StatsSection } from "./StatsSection";
import { TallyExitCardList } from "./TallyExitCardList";
import { TallyPointsChart } from "./TallyPointsChart";

/**
 * What a game counted manche by manche has to show: who gets out of a manche
 * first, and what a manche usually costs the table. Both need several parties
 * before they say anything, so each waits for its own to arrive.
 */
export function TallySections({
  tally,
}: Readonly<{
  tally: TallyFigures | null;
}>) {
  if (tally === null) {
    return null;
  }

  return (
    <>
      {tally.ladder !== null && tally.ladder.points.length > 0 ? (
        <StatsSection title={`Avancée moyenne des ${tally.ladder.label}s`}>
          <LadderProgressChart
            points={tally.ladder.points}
            top={tally.ladder.top}
          />
        </StatsSection>
      ) : null}

      {tally.ladder !== null && tally.ladder.efforts.length > 0 ? (
        <StatsSection title={`Ce que coûte chaque ${tally.ladder.label}`}>
          <RungEffortChart
            efforts={tally.ladder.efforts}
            rungLabel={tally.ladder.label}
          />
        </StatsSection>
      ) : null}

      {tally.bet === null ? null : (
        <BetSections
          stats={tally.bet.stats}
          stageLabel={tally.bet.stageLabel}
          hedgeLabel={tally.bet.hedgeLabel}
        />
      )}

      {/* Going out, and what a manche costs, are a shedding game's story: on a
          game played on bets nobody goes out and the points are a prize. */}
      {tally.bet === null && tally.exits.length > 0 ? (
        <StatsSection title="Qui sort le plus souvent">
          <TallyExitCardList stats={tally.exits} />
        </StatsSection>
      ) : null}

      {tally.bet === null && tally.histogram.length > 0 ? (
        <StatsSection title="Ce que coûte une manche">
          <TallyPointsChart bars={tally.histogram} />
        </StatsSection>
      ) : null}
    </>
  );
}
