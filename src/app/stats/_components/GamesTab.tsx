"use client";

import { useMemo, useState } from "react";
import { DateWindow } from "@/components/DateWindow";
import { InfoTip } from "@/components/InfoTip";
import { MultiSelectField } from "@/components/MultiSelectField";
import { OptionPicker, type PickerOption } from "@/components/OptionPicker";
import { PhaseShareBar } from "@/components/phases/PhaseShareBar";
import { PhaseStageChart } from "@/components/phases/PhaseStageChart";
import { StatTile } from "@/components/StatTile";
import { StatGroup, StatView } from "@/components/stats/StatGroup";
import type {
  BoardgameId,
  DiceSpec,
  GameStatsRecord,
  PhaseSpec,
  PlayerId,
  RoundGoal,
  ScoreSheetItem,
  StageSpec,
} from "@/lib/domain";
import { type BetStats, betStats } from "@/lib/game/bet-stats";
import { composeGoals, statsSheet } from "@/lib/game/extensions";
import { DEFAULT_STAGE_LABEL } from "@/lib/game/finished-setup";
import { formatDuration } from "@/lib/game/format-time";
import {
  boardgameOptions,
  computeGlobalStats,
  coPlayerOptions,
  filterRecords,
  type GlobalStats,
} from "@/lib/game/global-stats";
import {
  type LadderProgressPoint,
  ladderProgress,
  type RungEffort,
  rungEffort,
} from "@/lib/game/ladder-stats";
import {
  computeNeighbourStats,
  type NeighbourBoard,
} from "@/lib/game/neighbour-stats";
import {
  averageStageBreakdowns,
  type PhaseTotal,
  phaseTotals,
  type StageBreakdown,
} from "@/lib/game/phase-stats";
import { type PositionIndex, positionIndexes } from "@/lib/game/position-index";
import { scoreDirectionOf, winnerDirection } from "@/lib/game/scoring";
import { computeSeatStats, type SeatStat } from "@/lib/game/seat-stats";
import { tracksSpeedRecord } from "@/lib/game/speed-records";
import {
  computeTallyAverages,
  computeTallyExits,
  type TallyAverages,
  type TallyExitStat,
  type TallyPointsBar,
  tallyPointsHistogram,
} from "@/lib/game/tally-averages";
import { tracksPlayerTime } from "@/lib/game/turn-time";
import { tracksWorstScores, worstScoreSlices } from "@/lib/game/worst-scores";
import {
  computeZeroFinishes,
  type ZeroFinishStat,
} from "@/lib/game/zero-finishes";
import { useBoardgames } from "@/lib/hooks/use-boardgames";
import { usePlayedExtensions } from "@/lib/hooks/use-extensions";
import { BetSections } from "./BetSections";
import { CategoryCharts } from "./CategoryCharts";
import { GamePlayerTable } from "./GamePlayerTable";
import { GoalStatsTable } from "./GoalStatsTable";
import { LadderProgressChart } from "./LadderProgressChart";
import { PairStatsTabs } from "./PairStatsTabs";
import { PhaseTimeCardList } from "./PhaseTimeCardList";
import { RungEffortChart } from "./RungEffortChart";
import { SeatStats } from "./SeatStats";
import { StatsDiceDistribution } from "./StatsDiceDistribution";
import { StatsSection } from "./StatsSection";
import { TallyExitCardList } from "./TallyExitCardList";
import { TallyPointsChart } from "./TallyPointsChart";
import { TimeIndexInfo } from "./TimeIndexInfo";
import { ValueDistribution } from "./ValueDistribution";
import {
  type WorstScoreGameView,
  WorstScoreSection,
} from "./WorstScoreSection";
import { ZeroFinishCardList } from "./ZeroFinishCardList";

/** Distinct boardgames present in the records, sorted by name. */
function gameOptions(records: GameStatsRecord[]): PickerOption<string>[] {
  return boardgameOptions(records).map(game => ({
    value: game.id,
    label: game.name,
  }));
}

/**
 * "Jeux" tab: pick a game, then see its aggregated stats over the selected
 * parties. The set of parties can be narrowed by present players and by an end
 * date window. Which figures show adapts to the game (e.g. score only when the
 * game keeps one). Dice distribution for dice games is coming with dice
 * tracking.
 */
export function GamesTab({
  records,
}: Readonly<{ records: GameStatsRecord[] }>) {
  const games = useMemo(() => gameOptions(records), [records]);
  const [selected, setSelected] = useState(games[0]?.value ?? "");
  const [presentIds, setPresentIds] = useState<string[]>([]);
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");

  const active = games.some(g => g.value === selected)
    ? selected
    : (games[0]?.value ?? "");

  // Presence-filter options: players of the selected game, narrowed to those
  // who share a game with everyone already picked (so it never goes empty).
  const presenceOptions = useMemo(
    () =>
      coPlayerOptions(
        records.filter(r => r.boardgameId === active),
        presentIds,
      ),
    [records, active, presentIds],
  );

  const filters = useMemo(
    () => ({
      boardgameIds: [active as BoardgameId],
      playerIds: presentIds as PlayerId[],
      from: from || undefined,
      until: until || undefined,
    }),
    [active, presentIds, from, until],
  );

  const stats = useMemo(
    () => computeGlobalStats(records, filters),
    [records, filters],
  );

  // Dice games: aggregate every roll across the parties in scope.
  const dice = useMemo(() => {
    const scope = filterRecords(records, filters);
    const spec = scope.find(g => g.dice)?.dice ?? null;

    return { spec, rolls: scope.flatMap(g => g.diceRolls) };
  }, [records, filters]);

  // The final scores recorded across the parties in scope (drives the
  // distribution chart).
  const scores = useMemo(
    () =>
      filterRecords(records, filters)
        .flatMap(g => g.players)
        .map(p => p.score)
        .filter((s): s is number => s !== null),
    [records, filters],
  );

  const scored = stats.avgScore !== null;

  // Games raced rather than out-scored (Catan): everyone stops at the same
  // total, so the score spread says nothing and the length of the race says
  // everything. Only the parties actually played through the app count — one
  // keyed in after the fact never left the first lap, and would plant a phantom
  // « 1 tour » at the fast end of the chart.
  //
  // The two charts are one decision, not two: a race plots its length INSTEAD
  // of its totals. On Catan the finish line moves with the scenario and the
  // table, so the totals compare nothing; on Splendor everyone stops within a
  // point of the same figure, so they say nothing either.
  const roundsPlayed = useMemo(
    () =>
      filterRecords(records, filters)
        .filter(g => g.turns.length > 0)
        .map(g => g.rounds ?? 1),
    [records, filters],
  );

  // Turn-order breakdown, for games that opt into it (Catan): win rate and
  // average placement for the first / intermediate / last player to play.
  const { boardgames } = useBoardgames();
  const boardgame = boardgames.find(b => b.id === active) ?? null;
  const raced = tracksSpeedRecord(boardgame?.scoring ?? null);
  // How this game is scored, when one game is in scope — « Tous les jeux » has
  // no single answer, and every reader of it falls back the same way.
  const scoring = boardgame?.scoring ?? null;
  // The parties the filters left, for the sections that read a game's own
  // detail: the category breakdowns and the manche goals.
  const scopedRecords = useMemo(
    () => filterRecords(records, filters),
    [records, filters],
  );
  // Games played on a calendar (Wingspan): the goal tiles they were laid out
  // with, base game plus whatever its extensions add to the box.
  // Retired ones included: the parties played with them still count here.
  const played = usePlayedExtensions();
  const extensions = useMemo(
    () => played.filter(e => e.baseGameId === active),
    [played, active],
  );
  // Category games (Cascadia): the point-distribution charts, over every line
  // a party may have been scored on — its extensions' included.
  const categorySheet = useMemo(
    () =>
      boardgame?.scoring?.entry === "categories" &&
      boardgame.scoring.sheet !== undefined
        ? statsSheet(boardgame.scoring.sheet, extensions)
        : null,
    [boardgame, extensions],
  );
  const goalCatalogue = useMemo(
    () => composeGoals(boardgame?.roundGoals ?? [], extensions),
    [boardgame, extensions],
  );
  const seatStats = useMemo(
    () => computeSeatStats(scopedRecords, scoreDirectionOf(scoring)),
    [scopedRecords, scoring],
  );
  // Where each player tends to finish — only on one game that keeps scores:
  // « Tous les jeux » mixes games won high and low, and a game with no score
  // ranks nobody, so both leave the list to its win rate alone.
  const positions = useMemo(() => {
    if (scoring === null) {
      return null;
    }

    const indexes = positionIndexes(scopedRecords, scoreDirectionOf(scoring));

    return indexes.size > 0 ? indexes : null;
  }, [scopedRecords, scoring]);
  // Games whose points are shared in piles (Splito): the seat is half the
  // score, so « on perd quand il est à côté de nous » is a rule of the game and
  // not a superstition. Null everywhere else, where a neighbour is just the
  // player whose turn comes next.
  const neighbours = useMemo<NeighbourBoard | null>(
    () =>
      scoring?.entry === "pairs"
        ? computeNeighbourStats(scopedRecords, scoreDirectionOf(scoring))
        : null,
    [scopedRecords, scoring],
  );
  // Games counted manche by manche (Odin): they record no turn at all, so the
  // time tiles would read zero — the manches take their place, plus the two
  // breakdowns only several parties can show.
  const tallyMode = boardgame?.stages?.advance === "manual";
  // Whether a per-player time figure means anything here. « Tous les jeux »
  // mixes games that time a player with games that don't, so the figures stay
  // (they average only the parties that recorded one).
  const timed = boardgame === null || tracksPlayerTime(boardgame);
  const tally = useMemo(
    () =>
      tallyMode
        ? {
            averages: computeTallyAverages(scopedRecords),
            exits: computeTallyExits(scopedRecords),
            histogram: tallyPointsHistogram(
              scopedRecords,
              boardgame?.stages?.pointsStep ?? 1,
            ),
            ladder: ladderFigures(boardgame?.stages ?? null, scopedRecords),
            bet: betFigures(boardgame?.stages ?? null, scopedRecords),
            stageLabel: boardgame?.stages?.label ?? DEFAULT_STAGE_LABEL,
          }
        : null,
    [tallyMode, scopedRecords, boardgame],
  );
  // Games won by scoring little (Papayoo, Odin): the totals nobody wants back,
  // cut by the size of the table wherever the seat count moves the total. Null
  // for every other game — a worst total there is just a game played badly.
  const worst = useMemo<WorstScoreGameView | null>(() => {
    if (boardgame === null || !tracksWorstScores(boardgame)) {
      return null;
    }

    /* c8 ignore next 3 -- a game listed here is scored, by tracksWorstScores */
    const direction = boardgame.scoring
      ? winnerDirection(boardgame.scoring.winCondition)
      : "lowest";
    const slices = worstScoreSlices(scopedRecords, direction, {
      byPlayerCount: boardgame.scoring?.playerCountSensitive === true,
    }).map(slice => ({ ...slice, note: null }));

    return slices.length === 0
      ? null
      : { id: boardgame.id, name: boardgame.name, slices };
  }, [scopedRecords, boardgame]);

  // Games whose points are one fixed pile shared out between the players
  // (Papayoo): a party finished at nothing means the rest of the table took
  // the points instead, which is the one thing worth bragging about.
  const zeroes = useMemo(
    () =>
      boardgame?.scoring?.totalSum == null
        ? []
        : computeZeroFinishes(scopedRecords),
    [scopedRecords, boardgame],
  );

  // Games played in phases (Terraforming Mars): what each phase costs over the
  // parties in scope, and what an average generation of it is made of. Null for
  // every other game, and while none has been timed.
  const phaseFigures = useMemo<PhaseFigures | null>(() => {
    const played = scopedRecords.filter(r => (r.phaseTimes ?? []).length > 0);
    const specs = boardgame?.phases ?? null;
    const totals = phaseTotals(
      played.flatMap(r => r.phaseTimes ?? []),
      specs,
      played.length,
    );

    if (totals.length === 0) {
      return null;
    }

    return {
      totals,
      stages: averageStageBreakdowns(
        played.map(r => r.phaseTimes ?? []),
        specs,
      ),
      specs: specs ?? [],
      stageLabel: boardgame?.stages?.label ?? DEFAULT_STAGE_LABEL,
    };
  }, [scopedRecords, boardgame]);

  // The picked players, to compare against the table on the category charts.
  const comparePlayers = useMemo(
    () =>
      presentIds.length === 0
        ? undefined
        : presentIds.map(id => ({
            id: id as PlayerId,
            name: presenceOptions.find(o => o.id === id)?.name ?? "?",
          })),
    [presentIds, presenceOptions],
  );

  return (
    <div className="flex flex-col gap-6">
      <OptionPicker
        variant="chips"
        options={games}
        value={active}
        onChange={setSelected}
      />

      <div className="flex flex-col gap-4 rounded-xl border border-black/10 p-4 dark:border-white/10">
        <MultiSelectField
          label="Avec les joueurs"
          options={presenceOptions}
          selected={presentIds}
          onChange={setPresentIds}
        />
        <DateWindow
          from={from}
          until={until}
          onFrom={setFrom}
          onUntil={setUntil}
        />
      </div>

      {stats.gameCount === 0 ? (
        <p className="text-sm text-zinc-500">
          Aucune partie ne correspond à ces filtres.
        </p>
      ) : (
        <GameSections
          stats={stats}
          scored={scored}
          scores={raced ? null : scores}
          rounds={raced ? roundsPlayed : null}
          dice={dice}
          seatStats={seatStats}
          showSeatStats={boardgame?.trackSeatStats ?? false}
          neighbours={neighbours}
          categorySheet={categorySheet}
          scopedRecords={scopedRecords}
          comparePlayers={comparePlayers}
          goalCatalogue={
            boardgame?.stages?.advance === "schedule" ? goalCatalogue : null
          }
          timed={timed}
          tally={tally}
          worst={worst}
          zeroes={zeroes}
          phases={phaseFigures}
          positions={positions}
        />
      )}
    </div>
  );
}

/** The overall figures of the selected game, over the parties in scope. */
function OverallTiles({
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

/**
 * The overall figures of a game counted manche by manche. No time anywhere:
 * such a game records no turn, so « Temps de jeu moy. » and the two tour tiles
 * would all read zero. What replaces them is the length of a party in manches
 * and how heavy a manche usually is.
 */
function TallyOverallTiles({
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

/** The player with the most wins on this game, when there is one. */
function ChampionBanner({
  champion,
}: Readonly<{ champion: GlobalStats["players"][number] | null }>) {
  if (!champion || champion.wins === 0) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 text-sm">
      <span aria-hidden>🏆</span>
      <span>
        <span className="font-semibold">{champion.name}</span> domine ce jeu —{" "}
        {champion.wins} victoire{champion.wins > 1 ? "s" : ""} sur{" "}
        {champion.games}
      </span>
    </div>
  );
}

/**
 * What a game like Papayoo has to show and no other does: the totals nobody
 * wants back, read against the size of the table, and who gets away clean.
 *
 * The two answer to different rules — a worst total is a story wherever the
 * small score wins, while finishing at nothing only means something where the
 * points are one pile the table shares out — so each appears on its own.
 */
function SharedPileSections({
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

/**
 * What a game counted manche by manche has to show: who gets out of a manche
 * first, and what a manche usually costs the table. Both need several parties
 * before they say anything, so each waits for its own to arrive.
 */
function TallySections({
  tally,
}: Readonly<{
  tally: {
    exits: TallyExitStat[];
    histogram: TallyPointsBar[];
    ladder: LadderFigures | null;
    bet: BetFigures | null;
    stageLabel: string;
  } | null;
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

/** A laddered game's average climb, and what to call and scale it by. */
interface LadderFigures {
  /** What one rung is called, lower-cased (« phase »). */
  label: string;
  top: number;
  points: LadderProgressPoint[];
  efforts: RungEffort[];
}

/** The climb figures of a laddered game (Phase 10), null for any other. */
function ladderFigures(
  stages: StageSpec | null,
  records: readonly GameStatsRecord[],
): LadderFigures | null {
  const ladder = stages?.ladder;

  if (ladder === undefined) {
    return null;
  }

  return {
    label: ladder.label.toLowerCase(),
    top: ladder.steps.length,
    points: ladderProgress(records, ladder.steps.length),
    efforts: rungEffort(records, ladder.steps.length),
  };
}

/** A game played on bets' figures, and what to call its manches and hedge. */
interface BetFigures {
  stats: BetStats;
  stageLabel: string;
  hedgeLabel: string;
}

/** The bet figures of a game played on bets (Luz), null for any other. */
function betFigures(
  stages: StageSpec | null,
  records: readonly GameStatsRecord[],
): BetFigures | null {
  const bet = stages?.bet;

  if (stages === null || bet === undefined) {
    return null;
  }

  return {
    stats: betStats(records, bet, stages.count ?? 1),
    stageLabel: stages.label,
    hedgeLabel: bet.hedgeLabel,
  };
}

/** What a game played in phases costs, over the parties in scope. */
interface PhaseFigures {
  totals: PhaseTotal[];
  /** An average stage of it, stage by stage — empty until one is closed. */
  stages: StageBreakdown[];
  /** The boardgame's declared phases — the order and the colours come from it. */
  specs: PhaseSpec[];
  stageLabel: string;
}

/**
 * Where a game played in phases spends its evening, read twice: the shape of a
 * party as a whole, then what an average stage of it is made of.
 *
 * Boxed because those two readings answer different questions from the same
 * clocks, and side by side without a frame the second is easily taken for a
 * detail of the first.
 */
function PhaseSections({ phases }: Readonly<{ phases: PhaseFigures | null }>) {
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

/** Everything shown once the filters leave at least one party. */
function GameSections({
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
}: Readonly<{
  stats: GlobalStats;
  scored: boolean;
  /** Every score posted; null on a game that is raced — see {@link rounds}. */
  scores: number[] | null;
  /** Laps each party took, on a game that is raced; null for every other game. */
  rounds: number[] | null;
  dice: { spec: DiceSpec | null; rolls: number[] };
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
  tally: {
    averages: TallyAverages | null;
    exits: TallyExitStat[];
    histogram: TallyPointsBar[];
    ladder: LadderFigures | null;
    bet: BetFigures | null;
    stageLabel: string;
  } | null;
  /** The totals nobody wants back; null where a worst score says nothing. */
  worst: WorstScoreGameView | null;
  /** Who gets away clean; empty on a game whose points are not one pile. */
  zeroes: ZeroFinishStat[];
  /** The phase clocks of a game played in phases; null for every other game. */
  phases: PhaseFigures | null;
  /** Where each player tends to finish; null where the game ranks nobody. */
  positions: ReadonlyMap<PlayerId, PositionIndex> | null;
}>) {
  const champion = stats.players.reduce<GlobalStats["players"][number] | null>(
    (best, p) => (p.wins > (best?.wins ?? 0) ? p : best),
    null,
  );

  const others = (
    <>
      {rounds !== null && rounds.length > 0 ? (
        <StatsSection
          title={
            <>
              Répartition du nombre de tours
              <InfoTip label="Répartition du nombre de tours">
                <p>
                  Combien de <strong>tours de table</strong> il a fallu pour
                  qu&apos;une partie aille au bout — le chiffre qui compte sur
                  un jeu où tout le monde s&apos;arrête au même score.
                </p>
                <p>
                  Les parties <strong>saisies après coup</strong> n&apos;y sont
                  pas : aucun tour n&apos;y a été enregistré, donc leur durée
                  n&apos;a jamais été jouée.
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
    <StatsSection
      title={
        <>
          Statistiques des joueurs sur ce jeu
          {timed ? <TimeIndexInfo /> : null}
        </>
      }
    >
      <GamePlayerTable
        players={stats.players}
        scored={scored}
        timed={timed}
        exits={tally?.exits ?? null}
        positions={positions}
      />
    </StatsSection>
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
