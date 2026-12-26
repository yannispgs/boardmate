"use client";

import { useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import type {
  PlayerId,
  PopulatedGame,
  StageScore,
  TieBreakRecord,
  TieBreakRule,
} from "@/lib/domain";
import type { EndOutcome } from "@/lib/game/end-outcome";
import { composeGoals } from "@/lib/game/extensions";
import {
  type FinishedWinners,
  finishedWinners,
} from "@/lib/game/finished-winner";
import {
  type CorrectionSeed,
  changedStages,
  correctedTeamRanking,
  correctedTeamWinners,
  correctedWinners,
  correctionSeed,
  correctsByStage,
  keptTieBreak,
  recordedStages,
  resettledTieBreak,
  stageDerivedKeys,
  stageTotals,
  withStageEntry,
} from "@/lib/game/score-correction";
import { mergePrefill, scoreDirectionOf } from "@/lib/game/scoring";
import { stageGoalLabel, stageGoalPrefill } from "@/lib/game/stage";
import { lastStagePoints, type StageEntry } from "@/lib/game/stage-tally";
import { recordForWinners } from "@/lib/game/tie-break";
import { getGameRepository } from "@/lib/repositories";
import { toggled } from "@/lib/ui/selection";
import {
  type EntryMode,
  type FinishedEntry,
  finishedEntry,
} from "../../../_components/finished-entry";
import { ScoreEntrySection } from "../../../_components/ScoreEntrySection";
import { WinnerChoice } from "../../../_components/WinnerChoice";
import { TeamWinnerChoice } from "../../../finished/_components/TeamWinnerChoice";
import { PastStageCardList } from "./PastStageCardList";
import { ReopenedStagePrompt } from "./ReopenedStagePrompt";
import { goalIntro } from "./stage-intro";
import { stageTally } from "./stage-tallies";

/**
 * Correcting a finished party's scores, from its final score panel.
 *
 * The entry is the one « Ajouter une partie terminée » uses — the totals, the
 * category grid or the ring of piles — opened on what was recorded rather than
 * on blanks. A game that recorded its manches reopens them one by one, with the
 * prompt the table filled in during play: Odin's total is their sum, Wingspan's
 * « Objectifs de manche » line too. The winner is read off the corrected sheet; when leaders come out
 * level the table picks among them, with whoever was crowned before still
 * picked if they are still in the lead. Everything that is derived from the
 * scores — records, statistics — follows on its own, and the history keeps the
 * before and after of every line.
 *
 * The caller decides whether this may be offered at all (the permission, and a
 * scored game).
 */
export function ScoreCorrection({
  game,
  onSaved,
}: Readonly<{
  game: PopulatedGame;
  onSaved: () => void;
}>) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-center rounded-lg border border-black/15 px-4 py-2 text-sm font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
      >
        Corriger les scores
      </button>
    );
  }

  return (
    <CorrectionForm
      game={game}
      onCancel={() => setOpen(false)}
      onSaved={() => {
        // Closed before the reload lands: reopened, it seeds itself afresh
        // from the corrected party rather than from the one it replaced.
        setOpen(false);
        onSaved();
      }}
    />
  );
}

function CorrectionForm({
  game,
  onCancel,
  onSaved,
}: Readonly<{
  game: PopulatedGame;
  onCancel: () => void;
  onSaved: () => void;
}>) {
  const scoring = game.boardgame.scoring;
  const stageSpec = game.boardgame.stages;
  const seats = [...game.players].sort((a, b) => a.seatOrder - b.seatOrder);
  const players = seats.map(s => s.player);
  const ids = players.map(p => p.id);

  const [seed] = useState<CorrectionSeed | null>(() =>
    scoring ? correctionSeed(scoring, seats) : null,
  );
  const [entryMode, setEntryMode] = useState<EntryMode>(
    seed?.entryMode ?? "total",
  );
  const [totals, setTotals] = useState(seed?.totals ?? {});
  const [catRaw, setCatRaw] = useState(seed?.catRaw ?? {});
  const [piles, setPiles] = useState(seed?.piles ?? {});
  const [stageScores, setStageScores] = useState<StageScore[]>(
    game.stageScores,
  );
  const [editedStage, setEditedStage] = useState<number | null>(null);
  const [pointed, setPointed] = useState(0);
  const [picked, setPicked] = useState<PlayerId[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (scoring === null) {
    return null;
  }

  const byStage = correctsByStage(game.boardgame, game.stageScores);
  const lockedKeys = stageDerivedKeys(scoring, game.stageScores);
  const sheet = scoring.entry === "categories" ? (scoring.sheet ?? []) : [];
  const shownRaw =
    lockedKeys.length === 0
      ? catRaw
      : mergePrefill([catRaw, stageGoalPrefill(sheet, ids, stageScores)]);
  const stageLabel = stageSpec?.label ?? "Manche";
  const catalogue = composeGoals(game.boardgame.roundGoals, game.extensions);
  const recorded = recordedStages(stageScores);

  // Manches the table closed itself are read the way they were played — the
  // totals summed (Odin), or the climb (Phase 10): the same tally the board
  // runs on, its rules and its winner.
  const tally = byStage
    ? stageTally(game, players, scoreDirectionOf(scoring))
    : null;
  const ended = tally?.end(stageScores) ?? null;
  const climb = ended?.kind === "outcome" ? ended.outcome : null;

  // Closed by manche, the totals are the manches' sums, never typed.
  const typed = byStage
    ? { mode: "total" as const, totals: stageTotals(ids, stageScores) }
    : { mode: entryMode, totals };
  const entry = finishedEntry(
    scoring,
    players,
    typed.mode,
    typed.totals,
    shownRaw,
    piles,
  );
  const { candidates, choice } = classicChoice(scoring, players, entry, climb);
  const previousWinners = seats.filter(s => s.isWinner).map(s => s.playerId);
  const team = teamCorrection(game, seats, entry, previousWinners, climb);
  const after = Object.fromEntries(
    players.map(p => [p.id, entry.scoreOf(p.id) ?? 0]),
  );
  const resettled = resettledOnSheet(game, players, entry, after, {
    stageScores,
    team,
    climb,
  });
  const winners =
    (team && teamPick(team, picked)) ??
    picked ??
    resettled?.winners ??
    correctedWinners(
      choice.asked,
      choice.preselected,
      previousWinners,
      candidates.map(p => p.id),
    );
  const canSave = entry.scoresComplete && winners.length > 0 && !busy;

  /** Puts a reopened manche back with what was entered, and closes it. */
  function reenter(stage: number, points: StageEntry[]) {
    setStageScores(scores => withStageEntry(scores, stage, points));
    setPicked(null);
    setEditedStage(null);
  }

  async function save() {
    if (!canSave || scoring === null) {
      return;
    }

    setBusy(true);
    setError(null);

    const before = Object.fromEntries(seats.map(s => [s.playerId, s.score]));

    try {
      const repository = getGameRepository();

      await Promise.all(
        changedStages(game.stageScores, stageScores).map(stage =>
          repository.setStageScores(
            game.id,
            stage,
            stageScores.filter(s => s.stage === stage),
          ),
        ),
      );
      await repository.rescore(
        game.id,
        winners,
        players.map(p => ({
          playerId: p.id,
          score: entry.scoreOf(p.id) ?? 0,
          // Null on purpose when the totals were typed: a detail kept from
          // before would no longer add up to the corrected total.
          breakdown: entry.breakdownOf(p.id),
        })),
        // A tie-break never applies in teams.
        team === null
          ? correctedTieBreak(
              game.tieBreak,
              scoring,
              resettled,
              before,
              after,
              {
                before: previousWinners,
                after: winners,
              },
            )
          : null,
      );
      onSaved();
    } catch {
      setError("Impossible d'enregistrer la correction.");
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="score-correction"
      className="flex flex-col gap-4 rounded-xl border border-black/10 p-4 dark:border-white/10"
    >
      <h3 className="text-sm font-semibold">Corriger les scores</h3>

      {tally !== null ? (
        tally.board(stageScores, Number.POSITIVE_INFINITY, false)
      ) : (
        <ScoreEntrySection
          scoring={scoring}
          entry={entry}
          players={players}
          entryMode={entryMode}
          totals={totals}
          catRaw={shownRaw}
          piles={piles}
          readOnlyKeys={lockedKeys}
          onLockedCell={() => setPointed(n => n + 1)}
          teamMode={game.mode === "teams"}
          disabled={busy}
          onEntryMode={setEntryMode}
          onTotal={(id, text) => setTotals(t => ({ ...t, [id]: text }))}
          onCell={(id, key, text) =>
            setCatRaw(r => ({ ...r, [id]: { ...r[id], [key]: text } }))
          }
          onPile={(key, value) => setPiles(p => ({ ...p, [key]: value }))}
        />
      )}

      {lockedKeys.length > 0 && recorded.length > 0 ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Les points d&apos;objectif se corrigent {stageLabel.toLowerCase()} par{" "}
          {stageLabel.toLowerCase()}&nbsp;: touche celle à modifier ci-dessous.
        </p>
      ) : null}

      <PastStageCardList
        closed={recorded}
        stageLabel={stageLabel}
        players={players}
        disabled={busy}
        open
        pointed={pointed}
        onEdit={setEditedStage}
      />

      {team?.asked ? (
        <TeamWinnerChoice
          totals={team.candidates}
          players={players}
          winners={winners}
          scored
          onToggle={number => {
            const members =
              team.candidates.find(t => t.team === number)?.members ?? [];

            setPicked(
              members.every(id => winners.includes(id))
                ? winners.filter(id => !members.includes(id))
                : [...winners, ...members],
            );
          }}
        />
      ) : null}

      {choice.asked && team === null ? (
        <WinnerChoice
          candidates={candidates}
          winners={winners}
          tied={choice.tied}
          rules={choice.rules}
          onToggle={id => setPicked(toggled(winners, id))}
        />
      ) : null}

      <ErrorText message={error} />

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canSave}
          onClick={save}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          Enregistrer la correction
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-black/15 px-4 py-2 text-sm transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
        >
          Annuler
        </button>
      </div>

      {editedStage === null ? null : (
        <ReopenedStagePrompt
          game={game}
          tally={tally}
          stage={editedStage}
          stageLabel={stageLabel}
          players={players}
          recorded={recorded.find(st => st.stage === editedStage)?.points ?? {}}
          stageScores={stageScores}
          intro={goalIntro(
            stageGoalLabel(
              game.stages.find(st => st.stage === editedStage),
              catalogue,
            ),
          )}
          disabled={busy}
          onConfirm={points => reenter(editedStage, points)}
          onCancel={() => setEditedStage(null)}
        />
      )}
    </section>
  );
}

type Seat = PopulatedGame["players"][number];
type Player = Seat["player"];

/**
 * Still level, but on corrected lines: the game's own rules crown again from
 * the figures the app holds — see {@link resettledTieBreak}. Only for a classic
 * party (a climb and a team party decide their own way, and never on these
 * rules), once every score is in.
 */
function resettledOnSheet(
  game: PopulatedGame,
  players: Player[],
  entry: FinishedEntry,
  after: Record<string, number>,
  party: {
    stageScores: StageScore[];
    team: ReturnType<typeof teamCorrection>;
    climb: EndOutcome | null;
  },
): ReturnType<typeof resettledTieBreak> {
  const scoring = game.boardgame.scoring;
  const classic = party.team === null && party.climb === null;

  if (!classic || scoring === null || !entry.scoresComplete) {
    return null;
  }

  return resettledTieBreak(game.tieBreak, scoring, after, {
    breakdowns: sheetBreakdowns(players, entry),
    lastStage: lastStagePoints(party.stageScores),
  });
}

/**
 * The tie-break to save with a corrected classic party: the one settled again
 * on the corrected sheet when there is one (kept only for the winners it
 * names), else the old one while it still describes the party.
 */
function correctedTieBreak(
  record: TieBreakRecord | null,
  scoring: NonNullable<PopulatedGame["boardgame"]["scoring"]>,
  resettled: ReturnType<typeof resettledTieBreak>,
  before: Record<string, number | null>,
  after: Record<string, number>,
  winners: { before: PlayerId[]; after: PlayerId[] },
): TieBreakRecord | null {
  if (resettled !== null) {
    return recordForWinners(resettled.record, winners.after);
  }

  return keptTieBreak(
    record,
    scoring,
    before,
    after,
    winners.before,
    winners.after,
  );
}

/** Each player's corrected sheet line by line, for those who have one. */
function sheetBreakdowns(
  players: Player[],
  entry: FinishedEntry,
): Record<string, Record<string, number>> {
  return Object.fromEntries(
    players.flatMap(p => {
      const breakdown = entry.breakdownOf(p.id);

      return breakdown === null ? [] : [[p.id, breakdown]];
    }),
  );
}

/**
 * Who may be crowned on the corrected sheet, and how: among the best on the
 * sheet, or — on a laddered party — among the climb's contenders, by the climb.
 */
function classicChoice(
  scoring: NonNullable<PopulatedGame["boardgame"]["scoring"]>,
  players: Player[],
  entry: FinishedEntry,
  climb: EndOutcome | null,
): { candidates: Player[]; choice: FinishedWinners } {
  if (climb === null) {
    return {
      candidates: entry.winnerCandidates,
      choice: finishedWinners(scoring, players.length, entry.winnerCandidates),
    };
  }

  return {
    candidates: players.filter(p => climb.contenders?.includes(p.id)),
    choice: climbChoice(climb, scoring.tieBreak ?? []),
  };
}

/**
 * Played in teams, the same rules team for player: one best team on the
 * corrected sheet is crowned, level teams are asked about, keeping the team(s)
 * crowned before. The teams are ranked as the end ranked them — a climb by its
 * crowned climbers, anything else by summed points. Null in a classic party.
 */
function teamCorrection(
  game: PopulatedGame,
  seats: Seat[],
  entry: FinishedEntry,
  previousWinners: PlayerId[],
  climb: EndOutcome | null,
): ReturnType<typeof correctedTeamWinners> | null {
  if (game.mode !== "teams") {
    return null;
  }

  const ranked = correctedTeamRanking(
    seats.map(s => ({
      playerId: s.playerId,
      score: entry.scoreOf(s.playerId),
    })),
    seats,
    scoreDirectionOf(game.boardgame.scoring),
    climb,
  );

  return ranked ? correctedTeamWinners(ranked, previousWinners) : null;
}

/**
 * Who a corrected laddered party (Phase 10) is crowned by: the climb names the
 * winner when one player alone tops it on the fewest points; level, the table
 * is asked among those level — with the game's own tie-break named.
 */
function climbChoice(
  climb: EndOutcome,
  rules: TieBreakRule[],
): FinishedWinners {
  const settled = climb.winners.length === 1;

  return {
    asked: !settled,
    preselected: climb.winners,
    rules: settled ? [] : rules,
    tied: !settled,
  };
}

/**
 * Who a corrected team party crowns: the lone best team outright, else the
 * table's pick among the level teams (kept to them) or, untouched, the
 * preselection.
 */
function teamPick(
  team: ReturnType<typeof correctedTeamWinners>,
  picked: PlayerId[] | null,
): PlayerId[] {
  if (!team.asked || picked === null) {
    return team.preselected;
  }

  const level = new Set(team.candidates.flatMap(t => t.members));

  return picked.filter(id => level.has(id));
}
