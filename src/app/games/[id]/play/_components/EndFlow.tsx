"use client";

import type { PlayerId, PopulatedGame, StageScore } from "@/lib/domain";
import { type EndOutcome, settledRanking } from "@/lib/game/end-outcome";
import { tieAsked } from "@/lib/game/party-outcome";
import type { ScoreRecord } from "@/lib/game/score-records";
import { scoreDirectionOf } from "@/lib/game/scoring";
import { useScoreRecords } from "@/lib/hooks/use-score-records";
import { FinalScoreTable } from "./FinalScoreTable";
import { GameTieBreak } from "./GameTieBreak";
import { namedPlayers } from "./named-players";
import { PairScoreTable } from "./PairScoreTable";
import { RankingReveal } from "./RankingReveal";
import type { EndFlowState } from "./use-end-flow";

/**
 * What takes over the screen once the points are counted: the standings
 * climbing from the last place to the first, then — for the games scored on a
 * sheet — the sheet itself, laid out as it was filled in. Both hand over to the
 * finished party's own screen, so every game ends on the same one.
 */
export function EndFlow(props: EndFlowProps) {
  // A party played in teams takes no individual record: none is read, none
  // announced.
  return props.game.mode === "teams" ? (
    <EndScreens {...props} records={NO_RECORDS} />
  ) : (
    <ClassicEndFlow {...props} />
  );
}

type EndFlowProps = Readonly<{
  game: PopulatedGame;
  flow: EndFlowState;
  outcome: EndOutcome;
  /** The manches as the board holds them, for a tie broken on the last one. */
  stageScores: StageScore[];
  disabled: boolean;
}>;

/** A classic party: the records it takes, read once for both screens. */
function ClassicEndFlow(props: EndFlowProps) {
  // Read once here: the reveal announces them and the sheet it hands over to
  // keeps them, so a mark never flashes past.
  const records = useScoreRecords(
    props.game,
    props.outcome.ranking,
    props.outcome.winners,
  );

  return <EndScreens {...props} records={records} />;
}

function EndScreens({
  game,
  flow,
  outcome,
  stageScores,
  disabled,
  records,
}: EndFlowProps & Readonly<{ records: ReadonlyMap<PlayerId, ScoreRecord[]> }>) {
  const players = namedPlayers(game);

  if (flow.phase === "reveal") {
    return (
      <Reveal
        game={game}
        flow={flow}
        outcome={outcome}
        players={players}
        records={records}
        stageScores={stageScores}
        disabled={disabled}
      />
    );
  }

  const ranking = settledRanking(
    outcome,
    scoreDirectionOf(game.boardgame.scoring),
  );

  if (outcome.piles) {
    return (
      <PairScoreTable
        seats={players}
        piles={outcome.piles}
        ranking={ranking}
        records={records}
        onDone={flow.leaveSheet}
      />
    );
  }

  return (
    <FinalScoreTable
      sheet={game.boardgame.scoring?.sheet ?? []}
      players={players}
      values={outcome.values ?? {}}
      ranking={ranking}
      records={records}
      teams={outcome.teams}
      winners={outcome.winners}
      onDone={flow.leaveSheet}
    />
  );
}

const NO_RECORDS: ReadonlyMap<PlayerId, ScoreRecord[]> = new Map();

/** The standings, and the prompt that settles leaders who came out level. */
function Reveal({
  game,
  flow,
  outcome,
  players,
  records,
  stageScores,
  disabled,
}: Readonly<{
  game: PopulatedGame;
  flow: EndFlowState;
  outcome: EndOutcome;
  players: Array<{ id: PlayerId; name: string }>;
  records: ReadonlyMap<PlayerId, ScoreRecord[]>;
  stageScores: StageScore[];
  disabled: boolean;
}>) {
  // The boardgame's own secondary rules, for a game that ends level.
  const rules = game.boardgame.scoring?.tieBreak ?? [];

  return (
    <>
      <RankingReveal
        ranking={outcome.ranking}
        players={players}
        winners={outcome.winners}
        records={records}
        teams={outcome.teams}
        tieBreak={
          tieAsked(outcome)
            ? {
                // No rule in the box means the reveal can only offer to share
                // the win, so the button says so rather than promising more.
                label: rules.length > 0 ? "Départager" : "Victoire partagée",
                onOpen: () => flow.setTieOpen(true),
              }
            : null
        }
        onDone={flow.leaveReveal}
      />

      <GameTieBreak
        game={game}
        flow={flow}
        stageScores={stageScores}
        disabled={disabled}
      />
    </>
  );
}
