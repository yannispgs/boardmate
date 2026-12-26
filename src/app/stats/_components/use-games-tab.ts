"use client";

import { useMemo, useState } from "react";
import type { BoardgameId, GameStatsRecord, PlayerId } from "@/lib/domain";
import { composeGoals } from "@/lib/game/extensions";
import {
  categorySheetOf,
  comparePlayersOf,
  diceFigures,
  extensionsOf,
  gameOptions,
  lapsPlayed,
  neighboursOf,
  phaseFigures,
  positionsOf,
  postedScores,
  tallyFigures,
  worstScoreFigures,
  zeroFinishesOf,
} from "@/lib/game/game-stats-tab";
import {
  computeGlobalStats,
  coPlayerOptions,
  filterRecords,
} from "@/lib/game/global-stats";
import { scoreDirectionOf } from "@/lib/game/scoring";
import { computeSeatStats } from "@/lib/game/seat-stats";
import { tracksSpeedRecord } from "@/lib/game/speed-records";
import { tracksPlayerTime } from "@/lib/game/turn-time";
import { useBoardgames } from "@/lib/hooks/use-boardgames";
import { usePlayedExtensions } from "@/lib/hooks/use-extensions";
import type { GameSectionsProps } from "./GameSections";

/**
 * The « Jeux » tab's state — the game picked, the players required at the
 * table, the date window — and every figure its sections draw from it, over
 * the parties those filters leave.
 */
export function useGamesTab(records: GameStatsRecord[]) {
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

  const dice = useMemo(
    () => diceFigures(filterRecords(records, filters)),
    [records, filters],
  );

  const scores = useMemo(
    () => postedScores(filterRecords(records, filters)),
    [records, filters],
  );

  const scored = stats.avgScore !== null;

  // Games raced rather than out-scored (Catan): everyone stops at the same
  // total, so the score spread says nothing and the length of the race says
  // everything.
  //
  // The two charts are one decision, not two: a race plots its length INSTEAD
  // of its totals. On Catan the finish line moves with the scenario and the
  // table, so the totals compare nothing; on Splendor everyone stops within a
  // point of the same figure, so they say nothing either.
  const roundsPlayed = useMemo(
    () => lapsPlayed(filterRecords(records, filters)),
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
    () => extensionsOf(played, active),
    [played, active],
  );
  // Category games (Cascadia): the point-distribution charts, over every line
  // a party may have been scored on — its extensions' included.
  const categorySheet = useMemo(
    () => categorySheetOf(boardgame, extensions),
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
  const positions = useMemo(
    () => positionsOf(scopedRecords, scoring),
    [scopedRecords, scoring],
  );
  const neighbours = useMemo(
    () => neighboursOf(scopedRecords, scoring),
    [scopedRecords, scoring],
  );
  // Whether a per-player time figure means anything here. « Tous les jeux »
  // mixes games that time a player with games that don't, so the figures stay
  // (they average only the parties that recorded one).
  const timed = boardgame === null || tracksPlayerTime(boardgame);
  // Games counted manche by manche (Odin): they record no turn at all, so the
  // time tiles would read zero — the manches take their place, plus the two
  // breakdowns only several parties can show.
  const tally = useMemo(
    () => tallyFigures(boardgame?.stages, scopedRecords),
    [scopedRecords, boardgame],
  );
  const worst = useMemo(
    () => worstScoreFigures(boardgame, scopedRecords),
    [scopedRecords, boardgame],
  );
  const zeroes = useMemo(
    () => zeroFinishesOf(boardgame, scopedRecords),
    [scopedRecords, boardgame],
  );
  const phases = useMemo(
    () => phaseFigures(boardgame, scopedRecords),
    [scopedRecords, boardgame],
  );
  const comparePlayers = useMemo(
    () => comparePlayersOf(presentIds, presenceOptions),
    [presentIds, presenceOptions],
  );

  const sections: GameSectionsProps = {
    stats,
    scored,
    scores: raced ? null : scores,
    rounds: raced ? roundsPlayed : null,
    dice,
    seatStats,
    showSeatStats: boardgame?.trackSeatStats ?? false,
    neighbours,
    categorySheet,
    scopedRecords,
    comparePlayers,
    goalCatalogue:
      boardgame?.stages?.advance === "schedule" ? goalCatalogue : null,
    timed,
    tally,
    worst,
    zeroes,
    phases,
    positions,
  };

  return {
    games,
    active,
    setSelected,
    presenceOptions,
    presentIds,
    setPresentIds,
    from,
    setFrom,
    until,
    setUntil,
    gameCount: stats.gameCount,
    sections,
  };
}
