import type {
  GameStatsRecord,
  PlayerId,
  RoundGoal,
  ScoreSheetItem,
} from "@/lib/domain";
import {
  championOf,
  type DiceFigures,
  type PhaseFigures,
  type TallyFigures,
} from "@/lib/game/game-stats-tab";
import type { GlobalStats } from "@/lib/game/global-stats";
import type { NeighbourBoard } from "@/lib/game/neighbour-stats";
import type { PositionIndex } from "@/lib/game/position-index";
import type { SeatStat } from "@/lib/game/seat-stats";
import type { ZeroFinishStat } from "@/lib/game/zero-finishes";
import { CategoryCharts } from "./CategoryCharts";
import { ChampionBanner } from "./ChampionBanner";
import { GamePlayersSection } from "./GamePlayersSection";
import { GoalStatsTable } from "./GoalStatsTable";
import { OverallTiles } from "./OverallTiles";
import { PairStatsTabs } from "./PairStatsTabs";
import { PhaseSections } from "./PhaseSections";
import { RoundsDistribution } from "./RoundsDistribution";
import { SeatStats } from "./SeatStats";
import { SharedPileSections } from "./SharedPileSections";
import { StatsDiceDistribution } from "./StatsDiceDistribution";
import { StatsSection } from "./StatsSection";
import { TallyOverallTiles } from "./TallyOverallTiles";
import { TallySections } from "./TallySections";
import { ValueDistribution } from "./ValueDistribution";
import type { WorstScoreGameView } from "./WorstScoreSection";

/** What the sections of one game draw, over the parties in scope. */
export interface GameSectionsProps {
  stats: GlobalStats;
  scored: boolean;
  /** Every score posted; null on a game that is raced — see {@link rounds}. */
  scores: number[] | null;
  /** Laps each party took, on a game that is raced; null for every other game. */
  rounds: number[] | null;
  dice: DiceFigures;
  seatStats: SeatStat[];
  showSeatStats: boolean;
  /** Who your neighbours are worth; null on a game not scored in piles. */
  neighbours: NeighbourBoard | null;
  categorySheet: ScoreSheetItem[] | null;
  scopedRecords: GameStatsRecord[];
  comparePlayers: Array<{ id: PlayerId; name: string }> | undefined;
  /** The goal tiles of a game played on a calendar; null for every other game. */
  goalCatalogue: RoundGoal[] | null;
  /** Whether this game attributes the time it records to a single player. */
  timed: boolean;
  /** The manche figures of a game counted that way; null for every other game. */
  tally: TallyFigures | null;
  /** The totals nobody wants back; null where a worst score says nothing. */
  worst: WorstScoreGameView | null;
  /** Who gets away clean; empty on a game whose points are not one pile. */
  zeroes: ZeroFinishStat[];
  /** The phase clocks of a game played in phases; null for every other game. */
  phases: PhaseFigures | null;
  /** Where each player tends to finish; null where the game ranks nobody. */
  positions: ReadonlyMap<PlayerId, PositionIndex> | null;
}

/** Everything shown once the filters leave at least one party. */
export function GameSections({
  stats,
  scored,
  scores,
  rounds,
  dice,
  seatStats,
  showSeatStats,
  neighbours,
  categorySheet,
  scopedRecords,
  comparePlayers,
  goalCatalogue,
  timed,
  tally,
  worst,
  zeroes,
  phases,
  positions,
}: Readonly<GameSectionsProps>) {
  const champion = championOf(stats.players, scopedRecords);

  const others = (
    <>
      {rounds !== null && rounds.length > 0 ? (
        <RoundsDistribution rounds={rounds} />
      ) : null}

      {scored && scores !== null && scores.length > 0 ? (
        <StatsSection title="Répartition des scores">
          <ValueDistribution values={scores} />
        </StatsSection>
      ) : null}

      <TallySections tally={tally} />

      <SharedPileSections worst={worst} zeroes={zeroes} />

      <PhaseSections phases={phases} />

      {showSeatStats ? <SeatStats stats={seatStats} /> : null}

      {categorySheet ? (
        <StatsSection title="Répartition des points">
          <CategoryCharts
            sheet={categorySheet}
            records={scopedRecords}
            comparePlayers={comparePlayers}
          />
        </StatsSection>
      ) : null}

      {goalCatalogue ? (
        <StatsSection title="Objectifs de manche">
          <GoalStatsTable records={scopedRecords} catalogue={goalCatalogue} />
        </StatsSection>
      ) : null}

      {dice.spec && dice.rolls.length > 0 ? (
        <StatsSection title="Distribution des lancers de dés">
          <StatsDiceDistribution rolls={dice.rolls} spec={dice.spec} />
        </StatsSection>
      ) : null}
    </>
  );
  const table = (
    <GamePlayersSection
      players={stats.players}
      scored={scored}
      timed={timed}
      exits={tally?.exits ?? null}
      positions={positions}
    />
  );

  return (
    <>
      {tally ? (
        <TallyOverallTiles
          stats={stats}
          averages={tally.averages}
          stageLabel={tally.stageLabel}
          prize={tally.bet !== null}
        />
      ) : (
        <OverallTiles stats={stats} scored={scored} />
      )}
      <ChampionBanner champion={champion} />

      {neighbours === null ? (
        <>
          {others}
          {table}
        </>
      ) : (
        <PairStatsTabs
          board={neighbours}
          players={
            <>
              {table}
              {others}
            </>
          }
        />
      )}
    </>
  );
}
