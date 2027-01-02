"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useMemo, useState } from "react";

import { DraftNotice } from "@/components/DraftNotice";
import { ErrorText } from "@/components/ErrorText";
import { LoadError } from "@/components/LoadError";
import type {
  Boardgame,
  Player,
  PlayerId,
  ScoringSpec,
  StageLadder,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import {
  betFinished,
  blankBetManche,
  patchBetManche,
} from "@/lib/game/bet-finished";
import { readCamps } from "@/lib/game/end-camps";
import {
  finishedGoals,
  mergeCells,
  type StageGoalRaw,
} from "@/lib/game/finished-goals";
import { finishedSetup, missingPlayers } from "@/lib/game/finished-setup";
import { localDay } from "@/lib/game/game-filters";
import type { LadderEntryRules } from "@/lib/game/ladder";
import {
  blankManche,
  ladderFinished,
  type MancheFinished,
  patchManche,
} from "@/lib/game/ladder-finished";
import { remapPiles } from "@/lib/game/pair-scoring";
import {
  finishedTeams,
  toggledTeam,
  winnerQuestion,
} from "@/lib/game/party-outcome";
import { type StagePick, stageGoalPrefill } from "@/lib/game/stage";
import { formatFor } from "@/lib/game/team-mode";
import { useBoardgames } from "@/lib/hooks/use-boardgames";
import { useReadExtensions } from "@/lib/hooks/use-extensions";
import { useFields } from "@/lib/hooks/use-fields";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { useGames } from "@/lib/hooks/use-games";
import { useLatch } from "@/lib/hooks/use-latch";
import { usePlayers } from "@/lib/hooks/use-players";
import {
  alsoLost,
  blankFinishedParty,
  finishedPartyFields,
  fitFinishedParty,
} from "@/lib/ui/party-draft";
import { toggled } from "@/lib/ui/selection";
import { CampsChoice } from "../../_components/CampsChoice";
import { ExtensionPicker } from "../../_components/ExtensionPicker";
import {
  type FinishedEntry,
  finishedEntry,
} from "../../_components/finished-entry";
import { TeamSetup } from "../../_components/TeamsBlock";
import {
  extensionsPending,
  useDropRetired,
} from "../../_components/use-drop-retired";
import { useTeams } from "../../_components/use-teams";
import { BetMancheGrid } from "./BetMancheGrid";
import { BoardgamePicker } from "./BoardgamePicker";
import { LadderMancheGrid } from "./LadderMancheGrid";
import { MancheEntrySection } from "./MancheEntrySection";
import { PlayerSeatPicker } from "./PlayerSeatPicker";
import { ResultSection } from "./ResultSection";
import { TeamWinnerChoice } from "./TeamWinnerChoice";

/** Today where the reader is, for the default end-date field. */
function today(): string {
  return localDay(new Date().toISOString());
}

/**
 * What the form can file, read off the sheet — or, on a game entered manche by
 * manche, off the manches: who can win, whether the table has to say it, and
 * the scores.
 */
function readResult(
  entry: FinishedEntry,
  climb: MancheFinished | null,
  scoring: ScoringSpec | null,
  selected: Player[],
) {
  return {
    ...winnerQuestion(scoring, selected, entry.winnerCandidates, climb),
    scoresComplete:
      climb === null ? entry.scoresComplete : climb.error === null,
    scoreOf: climb === null ? entry.scoreOf : climb.scoreOf,
  };
}

/**
 * The manches' verdict a party in teams is crowned by: a climb's. Donnes in
 * teams are ranked on their summed points, as at the table.
 */
function teamVerdict(
  ladder: StageLadder | null,
  manches: MancheFinished | null,
): MancheFinished | null {
  return ladder === null ? null : manches;
}

/** Puts one manche's line right in whichever grid the game uses. */
function patchRow<T>(
  list: Array<{ key: number; manche: T }>,
  index: number,
  patch: (manche: T) => T,
): Array<{ key: number; manche: T }> {
  return list.map((m, i) =>
    i === index ? { ...m, manche: patch(m.manche) } : m,
  );
}

const sectionClass =
  "flex flex-col gap-3 rounded-xl border border-black/10 p-4 dark:border-white/10";

/**
 * Everything but a co-operative box, which has no result to record here yet.
 * Written as what is turned away rather than what is let in: a hybrid game is
 * played, ended and ranked exactly like a competitive one everywhere else in
 * the app, so an allow-list dropped it from this screen alone.
 */
function recordable(boardgame: Boardgame): boolean {
  return boardgame.isActive && boardgame.kind !== "cooperative";
}

/**
 * Records a game that was played away from the app — pick the game and what it
 * was played with, the table in seat order, the day it ended, then whatever was
 * written down: the final totals, or the sheet the game is really scored on.
 */
export function FinishedGameForm() {
  const router = useRouter();
  const boardgameList = useBoardgames();
  const playerList = usePlayers();
  const { boardgames } = boardgameList;
  const { players } = playerList;
  const { createFinished } = useGames();

  // Everything typed, in one value: what the draft keeps, ids only.
  const [party, setParty, setWhole] = useFields(() =>
    blankFinishedParty(today()),
  );
  const {
    endedAt,
    totals,
    entryMode,
    catRaw,
    piles,
    extensionIds,
    scenarioByExtension,
    picks,
    stageRaw,
    winnerIds,
    camps,
    mancheMode,
    manches,
    betManches,
  } = party;
  // What a resumed draft named that is no longer there to be chosen.
  const [gone, setGone] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nothing to choose from until both lists are read: the draft is read against
  // the blank form, and names its game and players in them.
  const opened = useLatch(
    [boardgameList, playerList].every(
      list => !list.loading && list.error === null,
    ),
  );
  const games = opened ? boardgames.filter(recordable) : [];
  const fields = useMemo(
    () => finishedPartyFields(boardgames.filter(recordable).map(b => b.id)),
    [boardgames],
  );
  const formDraft = useFormDraft({
    form: opened ? "finished" : null,
    fields,
    value: party,
    onResume: resumed => {
      const fitted = fitFinishedParty(
        resumed,
        players.filter(p => p.isActive).map(p => p.id),
      );

      setGone(fitted.lost);
      setWhole(fitted.value);
    },
  });

  const boardgame = boardgames.find(b => b.id === party.boardgameId) ?? null;
  const selected = party.playerIds.flatMap(id =>
    players.filter(p => p.id === id),
  );
  const offered = useReadExtensions(boardgame?.id ?? null);
  const extensions = offered ?? [];
  useDropRetired(offered, party, kept => {
    setGone(labels => [...labels, ...kept.lost]);
    setWhole(current => ({
      ...current,
      extensionIds: kept.extensionIds,
      scenarioByExtension: kept.scenarioByExtension,
      winnerIds: null,
    }));
  });
  // A game played with Oceania is scored on Oceania's sheet and was laid out
  // with its tiles, exactly as it would have been at launch.
  const { scoring, catalogue, schedule, stageLabel } = finishedSetup(
    boardgame,
    extensions.filter(e => extensionIds.includes(e.id)),
  );

  const goals = finishedGoals(
    schedule,
    picks,
    catalogue,
    selected.map(p => p.id),
    stageRaw,
  );

  const entry = finishedEntry(
    scoring,
    selected,
    entryMode,
    totals,
    catRaw,
    piles,
  );

  // A laddered game is read off its climb, not off the sheet: who can win, and
  // whether the table has to say it, come from there. So is a game played on
  // bets entered donne by donne, off its donnes.
  const ladder = boardgame?.stages?.ladder ?? null;
  const bet = boardgame?.stages?.bet ?? null;
  // How many manches the grid opens on: the game's own count, or a rung each.
  const opening = boardgame?.stages?.count ?? ladder?.steps.length ?? 0;
  // Phase 10's checks of a manche: points in fives, under what a hand can
  // hold, and a whole hand at the least without the phase down.
  const entryRules: LadderEntryRules = {
    fixed: false,
    step: boardgame?.stages?.pointsStep ?? 1,
    maxPoints: boardgame?.stages?.maxPoints ?? null,
    unclearedMin: ladder?.unclearedMin ?? 0,
  };
  const climb = readManches();
  const { candidates, choice, scoresComplete, scoreOf } = readResult(
    entry,
    climb,
    scoring,
    selected,
  );
  // Played in teams only when the game has a format for this many players.
  // Seating the teams turn about moves players, never what was entered for
  // them: scores are kept by player, and a shared pile follows the two players
  // it sits between for as long as they stay neighbours.
  const teamFormat = boardgame
    ? formatFor(boardgame.teamFormats, selected.length)
    : null;
  const teamPick = useTeams(
    boardgame?.id ?? "",
    teamFormat,
    selected,
    reseated => {
      const playerIds = reseated.map(s => s.id);

      setWhole(current => ({
        ...current,
        playerIds,
        piles: remapPiles(current.playerIds, playerIds, current.piles),
      }));
    },
    [party.teams, teams => setParty("teams", teams)],
  );
  const teamResult =
    teamPick.teams === undefined
      ? null
      : finishedTeams(
          selected.map(p => p.id),
          teamPick.teams,
          scoreOf,
          scoring,
          scoresComplete,
          teamVerdict(ladder, climb),
        );
  const effectiveWinners =
    winnerIds ?? teamResult?.preselected ?? choice.preselected;
  // Won by a camp: the winners follow from each player's fate instead.
  const endCamps = boardgame?.endCamps ?? null;
  const campResult =
    endCamps === null
      ? null
      : readCamps(
          endCamps,
          camps,
          selected.map(p => p.id),
        );

  /** Keeps or drops the winner: whatever changes the scores unsettles it. */
  function setWinnerIds(ids: PlayerId[] | null) {
    setParty("winnerIds", ids);
  }

  /** Lights or darkens a whole team as the winner. */
  function toggleTeam(team: number) {
    setWinnerIds(toggledTeam(teamResult?.totals ?? [], effectiveWinners, team));
  }

  function chooseBoardgame(b: Boardgame) {
    setWhole(current => ({
      // The day and the table are not the game's: they stay.
      ...blankFinishedParty(current.endedAt),
      playerIds: current.playerIds,
      teams: current.teams,
      boardgameId: b.id,
      // A category sheet is long to fill in after the fact, so it opens on the
      // total. Shared piles are the opposite: they are what was on the table,
      // and the total is the multiplication the app is there to do.
      entryMode: b.scoring?.entry === "pairs" ? "detail" : "total",
    }));
  }

  function togglePlayer(p: Player) {
    setWhole(current => ({
      ...current,
      winnerIds: null,
      // A pile is named after its place round the table, so changing who sits
      // there makes the counted ones meaningless.
      piles: {},
      playerIds: toggled(current.playerIds, p.id),
    }));
  }

  /**
   * Writes the manches' sum into the sheet's « Objectifs de manche » line. The
   * line stays typeable afterwards: the detail proposes the total it implies,
   * it doesn't own it — a sheet and a board can legitimately disagree, and the
   * one written down that night wins.
   */
  function fillDerived(nextPicks: StagePick[], nextRaw: StageGoalRaw) {
    const playerIds = selected.map(p => p.id);
    const next = finishedGoals(
      schedule,
      nextPicks,
      catalogue,
      playerIds,
      nextRaw,
    );

    if (!next.complete || scoring?.sheet === undefined) {
      return;
    }

    // The same cells a game played in the app carries to its end-of-game sheet.
    const cells = stageGoalPrefill(scoring.sheet, playerIds, next.scores);

    setWinnerIds(null);
    setParty("catRaw", raw => mergeCells(raw, cells));
  }

  /** The night read off its manches, on a game entered that way — or null. */
  function readManches(): MancheFinished | null {
    const ids = selected.map(p => p.id);

    if (ladder !== null) {
      return ladderFinished(
        mancheMode,
        ids,
        totals,
        manches.map(m => m.manche),
        ladder.steps.length,
        entryRules,
      );
    }

    // The totals alone go through the ordinary sheet: they say who won.
    return bet === null || mancheMode === "total"
      ? null
      : betFinished(
          ids,
          betManches.map(m => m.manche),
          bet,
          stageLabel,
        );
  }

  /** Adds `count` empty manches at the end of the grid. */
  function addManches(count: number) {
    const ids = selected.map(p => p.id);

    setWhole(current => {
      const taken = [...current.manches, ...current.betManches].map(m => m.key);
      const first = Math.max(-1, ...taken) + 1;
      const keys = Array.from({ length: count }, (_unused, i) => first + i);
      const added =
        bet === null
          ? {
              manches: [
                ...current.manches,
                ...keys.map(key => ({ key, manche: blankManche(ids) })),
              ],
            }
          : {
              betManches: [
                ...current.betManches,
                ...keys.map(key => ({ key, manche: blankBetManche(ids) })),
              ],
            };

      return { ...current, ...added, winnerIds: null };
    });
  }

  /** The grid of the game's manches: Luz's donnes, or Phase 10's climb. */
  function mancheGrid(): ReactNode {
    if (bet !== null) {
      return (
        <BetMancheGrid
          stageLabel={stageLabel}
          manches={betManches.map(m => m.manche)}
          keys={betManches.map(m => m.key)}
          players={selected}
          bet={bet}
          disabled={submitting}
          onChange={(index, playerId, patch) => {
            setWinnerIds(null);
            setParty("betManches", list =>
              patchRow(list, index, manche =>
                patchBetManche(manche, playerId, patch, bet, index + 1),
              ),
            );
          }}
          onRemove={removeManche}
        />
      );
    }

    return ladder === null ? null : (
      <LadderMancheGrid
        manches={manches.map(m => m.manche)}
        keys={manches.map(m => m.key)}
        players={selected}
        ladder={ladder}
        rules={entryRules}
        disabled={submitting}
        onChange={(index, playerId, patch) => {
          setWinnerIds(null);
          setParty("manches", list =>
            patchRow(list, index, manche =>
              patchManche(manche, playerId, patch, entryRules),
            ),
          );
        }}
        onRemove={removeManche}
      />
    );
  }

  /** The manches' own entry, or the totals alone: null on any other game. */
  function mancheEntry(): ReactNode {
    return (ladder === null && bet === null) || scoring === null ? null : (
      <MancheEntrySection
        scoring={scoring}
        stageLabel={stageLabel}
        players={selected}
        mode={mancheMode}
        totals={totals}
        grid={mancheGrid()}
        error={climb?.error ?? null}
        disabled={submitting}
        onMode={mode => {
          setWinnerIds(null);
          setParty("mancheMode", mode);

          // A game played to its end lasts at least as many manches as
          // the ladder has rungs (Phase 10), or exactly its count (Luz),
          // so the grid opens on that many rather than on nothing.
          if (
            mode === "detail" &&
            manches.length === 0 &&
            betManches.length === 0
          ) {
            addManches(opening);
          }
        }}
        onTotal={(id, text) => {
          setWinnerIds(null);
          setParty("totals", t => ({ ...t, [id]: text }));
        }}
        onAddManche={() => addManches(1)}
      />
    );
  }

  /** Who won, asked the game's own way: null for the classic choice. */
  function winnerEntry(): ReactNode {
    if (endCamps !== null) {
      return (
        <CampsChoice
          spec={endCamps}
          players={selected}
          entry={camps}
          note={campResult?.note ?? null}
          disabled={submitting}
          onChange={next => setParty("camps", next)}
        />
      );
    }

    return teamResult === null ? null : (
      <TeamWinnerChoice
        totals={teamResult.totals}
        players={selected}
        winners={effectiveWinners}
        scored={scoring !== null}
        onToggle={toggleTeam}
      />
    );
  }

  function removeManche(index: number) {
    setWinnerIds(null);
    setParty("manches", list => list.filter((_m, i) => i !== index));
    setParty("betManches", list => list.filter((_m, i) => i !== index));
  }

  const missing = boardgame && missingPlayers(boardgame, selected.length);
  const canSubmit =
    boardgame !== null &&
    !extensionsPending(extensionIds, offered) &&
    missing === null &&
    scoresComplete &&
    (campResult?.complete ?? effectiveWinners.length > 0) &&
    teamPick.valid &&
    !submitting;

  async function submit() {
    if (!canSubmit || !boardgame) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await createFinished({
        boardgameId: boardgame.id,
        endedAt: new Date(`${endedAt}T12:00:00`).toISOString(),
        winnerIds: campResult?.winners ?? effectiveWinners,
        players: selected.map((p, index) => ({
          playerId: p.id,
          seatOrder: index,
          score: scoreOf(p.id),
          breakdown: climb === null ? entry.breakdownOf(p.id) : null,
          fate: campResult?.fates[index].fate,
        })),
        // Given only in a party in teams: its presence is what makes one.
        ...(teamPick.teams === undefined ? {} : { teams: teamPick.teams }),
        extensionIds,
        scenarioByExtension,
        // All or nothing: a half-remembered calendar is not recorded at all.
        stages: goals.complete ? goals.stages : [],
        stageScores: climb === null ? goals.scores : climb.stageScores,
      });
      formDraft.forget();
      router.push("/games");
    } catch (cause) {
      reportError(cause, "finished-game");
      setError("Impossible d'enregistrer la partie.");
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <DraftNotice draft={alsoLost(formDraft, gone)} />

      <LoadError
        message={boardgameList.error ?? playerList.error}
        onRetry={() =>
          Promise.all([boardgameList.reload(), playerList.reload()])
        }
      />

      <BoardgamePicker
        boardgames={games}
        selected={boardgame}
        className={sectionClass}
        onPick={chooseBoardgame}
      />

      {boardgame && extensions.length > 0 ? (
        <ExtensionPicker
          extensions={extensions}
          selected={extensionIds}
          scenarioByExtension={scenarioByExtension}
          players={selected.length}
          onToggle={id => {
            setWinnerIds(null);
            setParty("extensionIds", prev => toggled(prev, id));
          }}
          onPickScenario={(extension, id) => {
            setParty("scenarioByExtension", prev => ({
              ...prev,
              [extension]: id,
            }));
          }}
        />
      ) : null}

      {boardgame ? (
        <PlayerSeatPicker
          className={sectionClass}
          players={players.filter(p => p.isActive)}
          selected={selected}
          missing={missing}
          onToggle={togglePlayer}
        />
      ) : null}

      {teamFormat === null ? null : (
        <section className={sectionClass}>
          <TeamSetup
            pick={teamPick}
            players={selected}
            onTouched={() => setWinnerIds(null)}
          />
        </section>
      )}

      {boardgame && missing === null ? (
        <ResultSection
          className={sectionClass}
          endedAt={endedAt}
          maxDay={today()}
          players={selected}
          scoring={scoring}
          entry={entry}
          entryMode={entryMode}
          stageLabel={stageLabel}
          catalogue={catalogue}
          schedule={schedule}
          picks={picks}
          stageRaw={stageRaw}
          goals={goals}
          totals={totals}
          catRaw={catRaw}
          piles={piles}
          winners={effectiveWinners}
          candidates={candidates}
          scoreEntry={mancheEntry()}
          choice={choice}
          winnerEntry={winnerEntry()}
          teamMode={teamResult !== null}
          disabled={submitting}
          onEndedAt={day => setParty("endedAt", day)}
          onPicks={next => {
            setParty("picks", next);
            fillDerived(next, stageRaw);
          }}
          onStageCell={(id, key, text) => {
            const next: StageGoalRaw = {
              ...stageRaw,
              [id]: { ...stageRaw[id], [key]: text },
            };

            setParty("stageRaw", next);
            fillDerived(picks, next);
          }}
          onEntryMode={mode => {
            setWinnerIds(null);
            setParty("entryMode", mode);
          }}
          onTotal={(id, text) => {
            setWinnerIds(null);
            setParty("totals", t => ({ ...t, [id]: text }));
          }}
          onCell={(id, key, text) => {
            setWinnerIds(null);
            setParty("catRaw", r => ({
              ...r,
              [id]: { ...r[id], [key]: text },
            }));
          }}
          onPile={(key, value) => {
            setWinnerIds(null);
            setParty("piles", p => ({ ...p, [key]: value }));
          }}
          onWinner={id => setWinnerIds(toggled(effectiveWinners, id))}
        />
      ) : null}

      <ErrorText message={error} />

      <button
        type="button"
        onClick={submit}
        disabled={!canSubmit}
        className="self-start rounded-lg bg-indigo-600 px-5 py-2.5 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
      >
        {submitting ? "Enregistrement…" : "Enregistrer la partie"}
      </button>
    </div>
  );
}
