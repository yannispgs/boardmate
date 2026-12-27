/**
 * How a party comes out — the one place its three ways in agree on it.
 *
 * A party is concluded at the table (the live end of a game), corrected once it
 * is in the books (« Corriger les scores »), or typed in after the fact
 * (« Ajouter une partie terminée »). The three read the same sheet the same
 * way: who is level at the top, who is crowned, how teams win, whether the
 * table is asked, whether a tie-break once settled still holds or is replayed,
 * and what is written with the party. Each entry point keeps what is truly its
 * own — the reveal and its tie-break prompt at the table, the decision kept
 * from before in a correction, no tie-break pop-up at all on the after-the-fact
 * form — and says so through the arguments it passes here.
 *
 * Built on the primitives it composes ({@link loneLeader},
 * {@link resolveTieBreak}, the team totals, the corrections' kept and replayed
 * tie-breaks), each tested where it lives.
 *
 * Pure: no vendor types, no React, unit-tested.
 */

import type {
  GameMode,
  PlayerId,
  ScoringSpec,
  TieBreakRecord,
  TieBreakRule,
} from "@/lib/domain";
import {
  climbInTeams,
  climbLeaders,
  type EndOutcome,
  type FinalScores,
  inTeams,
  type SeatTeam,
  teamResult,
} from "./end-outcome";
import { type FinishedWinners, finishedWinners } from "./finished-winner";
import {
  correctedTeamRanking,
  correctedTeamWinners,
  correctedWinners,
  keptTieBreak,
  resettledTieBreak,
} from "./score-correction";
import { type ScoreDirection, scoreDirectionOf } from "./scoring";
import {
  type RankedTeam,
  type TeamTotal,
  teamTotals,
  teamWinners,
  wholeTeams,
} from "./team-mode";
import {
  leadersOf,
  loneLeader,
  recordForWinners,
  resolveTieBreak,
  tieBreakRecord,
} from "./tie-break";

/**
 * The way live totals are read: the race is won on the most points, as the
 * target-reached prompt reads them.
 */
const LIVE_DIRECTION = "highest";

/** One seat and how it scored, as the after-the-fact entries read it. */
type ScoreOf = (id: PlayerId) => number | null;

// ─── Who is level, who leads ────────────────────────────────────────────────

/**
 * The players sharing the best score on a sheet the table filled in — the
 * candidates of the winner question. Nobody while a score is missing: the
 * leader of a half-filled sheet can't be trusted. An unscored game has no
 * score to lead on, so every player is a candidate.
 */
export function sheetLeaders<P extends { id: PlayerId }>(
  scored: boolean,
  direction: ScoreDirection,
  complete: boolean,
  players: readonly P[],
  scoreOf: ScoreOf,
): P[] {
  if (!scored) {
    return [...players];
  }

  if (!complete) {
    return [];
  }

  const level = leadersOf(
    players.map(p => ({ playerId: p.id, score: scoreOf(p.id) as number })),
    direction,
  );

  return players.filter(p => level.includes(p.id));
}

/**
 * The leader the end-of-game score form crowns as it is filled in: nobody while
 * a score is missing, nor while leaders are level — the form doesn't give the ex
 * æquo away before the reveal reaches the place they share.
 */
export function typedLeader(
  entries: ReadonlyArray<{ playerId: PlayerId; score: number | null }>,
  direction: ScoreDirection,
): PlayerId | null {
  if (entries.some(e => e.score === null)) {
    return null;
  }

  return loneLeader(
    // Every score is in: checked just above.
    entries.map(e => ({ playerId: e.playerId, score: e.score as number })),
    direction,
  );
}

/**
 * Whether the outcome stops on a tie the table has to settle: leaders level,
 * so nobody is crowned yet.
 */
export function tieAsked(outcome: EndOutcome): boolean {
  return outcome.winners.length === 0;
}

/**
 * The scores the tie-break prompt separates: only the contenders' — on a
 * laddered game, a lower total on a lower phase is no claim to the win.
 */
export function contenderScores(outcome: EndOutcome): Record<string, number> {
  return Object.fromEntries(
    outcome.scores
      .filter(
        s =>
          outcome.contenders === undefined ||
          outcome.contenders.includes(s.playerId),
      )
      .map(s => [s.playerId, s.score]),
  );
}

// ─── The winner question (after the fact, and in a correction) ──────────────

/**
 * Who a count read off the manches crowns, or whether the table is asked:
 * settled when exactly one player is left, level when several are. Shared by
 * Phase 10's climb and Luz's donnes, typed after the fact or corrected.
 */
export function crownOrAsk(left: readonly PlayerId[]): {
  asked: boolean;
  preselected: PlayerId[];
  tied: boolean;
} {
  const settled = left.length === 1;

  return {
    asked: !settled,
    preselected: settled ? [...left] : [],
    tied: !settled,
  };
}

/**
 * A count that decides the winner its own way rather than on the sheet — a
 * climb, donnes: the players the win is between, and how the question stands.
 */
export interface CountVerdict {
  candidates: readonly PlayerId[];
  asked: boolean;
  preselected: PlayerId[];
  tied: boolean;
}

/**
 * A climb's end (Phase 10, fewest points first) as the verdict the winner
 * question reads.
 */
export function climbVerdict(climb: EndOutcome): CountVerdict {
  return {
    candidates: climbLeaders(climb, "lowest"),
    ...crownOrAsk(climb.winners),
  };
}

/**
 * Who may be crowned, and how: among the best on the sheet, or — on a game whose
 * manches decide (a climb, donnes) — among the count's own candidates, by the
 * count. The game's own tie-break rules are named whenever those asked about
 * are level, never applied: the table settles it over the box.
 */
export function winnerQuestion<P extends { id: PlayerId }>(
  scoring: ScoringSpec | null,
  players: readonly P[],
  leaders: P[],
  count: CountVerdict | null,
): { candidates: P[]; choice: FinishedWinners } {
  if (count === null) {
    return {
      candidates: leaders,
      choice: finishedWinners(scoring, players.length, leaders),
    };
  }

  return {
    candidates: players.filter(p => count.candidates.includes(p.id)),
    choice: {
      asked: count.asked,
      preselected: count.preselected,
      rules: count.tied ? (scoring?.tieBreak ?? []) : [],
      tied: count.tied,
    },
  };
}

// ─── Teams ──────────────────────────────────────────────────────────────────

/**
 * A party typed in after the fact in teams: each team's total, in team order,
 * and the best team(s) proposed as winners once every score is in — level
 * teams all of them, the team mode's own rule for a tie. A climb (Phase 10,
 * `climb` set) proposes the whole team of whoever it crowned, or of everyone
 * still level on it, as {@link climbInTeams} does at the table: its points only
 * separate climbers. Known by its totals alone, it proposes nobody.
 */
export function finishedTeams(
  playerIds: readonly PlayerId[],
  teams: readonly number[],
  scoreOf: ScoreOf,
  scoring: ScoringSpec | null,
  complete: boolean,
  climb: CountVerdict | null,
): { totals: TeamTotal[]; preselected: PlayerId[] } {
  const totals = teamTotals(
    playerIds.map((playerId, i) => ({
      playerId,
      team: teams[i],
      score: scoreOf(playerId),
    })),
  );

  if (climb !== null) {
    const crowned = climb.tied ? climb.candidates : climb.preselected;
    const seats = playerIds.map((playerId, i) => ({
      playerId,
      team: teams[i],
    }));

    return { totals, preselected: wholeTeams(crowned, seats) };
  }

  const preselected =
    scoring !== null && complete
      ? teamWinners(totals, scoreDirectionOf(scoring))
      : [];

  return { totals, preselected };
}

/** How a party in teams stands in a correction — see {@link correctedTeams}. */
export type TeamCorrection = ReturnType<typeof correctedTeamWinners>;

/**
 * Played in teams, a correction's rules team for player: one best team on the
 * corrected sheet is crowned, level teams are asked about, keeping the team(s)
 * crowned before. The teams are ranked as the end ranked them — a climb by its
 * crowned climbers, anything else by summed points. Null in a classic party.
 */
export function correctedTeams(
  mode: GameMode,
  seats: readonly SeatTeam[],
  scoreOf: ScoreOf,
  previous: readonly PlayerId[],
  direction: ScoreDirection,
  climb: EndOutcome | null,
): TeamCorrection | null {
  if (mode !== "teams") {
    return null;
  }

  const ranked = correctedTeamRanking(
    seats.map(s => ({ playerId: s.playerId, score: scoreOf(s.playerId) })),
    seats,
    direction,
    climb,
  );

  return ranked ? correctedTeamWinners(ranked, previous) : null;
}

/**
 * Who a corrected team party crowns: the lone best team outright, else the
 * table's pick among the level teams (kept to them) or, untouched, the
 * preselection.
 */
export function teamPick(
  team: TeamCorrection,
  picked: readonly PlayerId[] | null,
): PlayerId[] {
  if (!team.asked || picked === null) {
    return team.preselected;
  }

  const level = new Set(team.candidates.flatMap(t => t.members));

  return picked.filter(id => level.has(id));
}

/**
 * The winners with a whole team lit or darkened, as the after-the-fact form and
 * the correction offer the teams.
 */
export function toggledTeam(
  candidates: readonly TeamTotal[],
  winners: readonly PlayerId[],
  team: number,
): PlayerId[] {
  const members = candidates.find(t => t.team === team)?.members ?? [];

  return members.every(id => winners.includes(id))
    ? winners.filter(id => !members.includes(id))
    : [...winners, ...members];
}

// ─── The live end ───────────────────────────────────────────────────────────

/** How a party is played, as the live end reads it. */
export interface PartyPlay {
  mode: GameMode;
  seats: readonly SeatTeam[];
}

/**
 * The outcome as this party is played: in teams, the members' points summed
 * and the whole best team crowned — level teams all of them, so a team party
 * never stops on a tie-break. `direction` is the one the outcome was ranked
 * by: a sheet or a ring of piles is always read highest-first.
 */
export function asPlayed(
  outcome: EndOutcome,
  party: PartyPlay,
  direction: ScoreDirection = "highest",
): EndOutcome {
  return party.mode === "teams"
    ? inTeams(outcome, party.seats, direction)
    : outcome;
}

/** A climb as this party is played: its crowned climbers rank it, not points. */
export function climbAsPlayed(
  outcome: EndOutcome,
  party: PartyPlay,
  direction: ScoreDirection,
): EndOutcome {
  return party.mode === "teams"
    ? climbInTeams(outcome, party.seats, direction)
    : outcome;
}

/**
 * The tie-break a finished party is written with: none in teams, whatever the
 * ending — a team wins whole, so its members are no ex æquo, and level teams
 * all win without any rule to apply.
 */
export function savedTieBreak(
  mode: GameMode,
  record: TieBreakRecord | null,
): TieBreakRecord | null {
  return mode === "teams" ? null : record;
}

/** Who a party is written as won by, and the tie-break that explains it. */
export interface Crowned {
  winners: PlayerId[];
  tieBreak: TieBreakRecord | null;
}

/**
 * A winner named by hand. In teams a team wins whole — picking from every team
 * is a shared win — and several names is a team, not a tie-break to record.
 * Otherwise several names is a shared victory the table decided on, with no
 * score to explain it.
 */
export function handPicked(
  party: PartyPlay,
  winnerIds: readonly PlayerId[],
): Crowned {
  if (party.mode === "teams") {
    return { winners: wholeTeams(winnerIds, party.seats), tieBreak: null };
  }

  return {
    winners: [...winnerIds],
    tieBreak:
      winnerIds.length > 1
        ? { tied: [...winnerIds], steps: [], shared: true }
        : null,
  };
}

/**
 * Who the target-reached prompt of a live-scored game proposes, already
 * resolved through the game's own rules (Catan hands the tie to whoever holds
 * the turn) — or, in teams, the best team on the live totals, whole.
 * `tieBreak` is what the rules recorded; `shownTieBreak` what the prompt
 * explains, none in teams.
 */
export function liveProposal(
  party: PartyPlay,
  scores: Readonly<Record<string, number>>,
  rules: TieBreakRule[],
  currentPlayerId: PlayerId | null,
): {
  team: { teams: RankedTeam[]; winners: PlayerId[] } | null;
  winners: PlayerId[];
  tieBreak: TieBreakRecord | null;
  shownTieBreak: TieBreakRecord | null;
} {
  const live = party.seats.map(s => ({
    playerId: s.playerId,
    score: scores[s.playerId] ?? 0,
  }));
  const resolved = resolveTieBreak(live, LIVE_DIRECTION, rules, {
    currentPlayerId,
  });
  const team =
    party.mode === "teams"
      ? teamResult(live, party.seats, LIVE_DIRECTION)
      : null;
  const tieBreak = tieBreakRecord(resolved);

  return {
    team,
    winners: team?.winners ?? resolved.winners,
    tieBreak,
    shownTieBreak: team ? null : tieBreak,
  };
}

/**
 * A live-scored party ended on its prompt. In teams the live totals crown the
 * best team, whoever reached the target — the same rule as every other team
 * ending, no tie-break.
 */
export function liveEnded(
  party: PartyPlay,
  winnerIds: PlayerId[],
  scores: FinalScores,
  tieBreak: TieBreakRecord | null,
): Crowned {
  if (party.mode !== "teams") {
    return { winners: winnerIds, tieBreak };
  }

  return {
    winners:
      teamResult(scores, party.seats, LIVE_DIRECTION)?.winners ?? winnerIds,
    tieBreak: null,
  };
}

// ─── The correction ─────────────────────────────────────────────────────────

/** One recorded seat as the correction decides on it. */
export interface CorrectedSeat extends SeatTeam {
  /** The score recorded before the correction. */
  score: number | null;
  isWinner: boolean;
}

/** Everything the correction of a finished party decides its outcome on. */
export interface CorrectionInput<P extends { id: PlayerId }> {
  scoring: ScoringSpec;
  mode: GameMode;
  /** The seats as recorded, in seat order. */
  seats: readonly CorrectedSeat[];
  players: readonly P[];
  /** The leaders of the corrected sheet — see {@link sheetLeaders}. */
  leaders: P[];
  /** The corrected entry, once read. */
  scoreOf: ScoreOf;
  breakdownOf: (id: PlayerId) => Record<string, number> | null;
  complete: boolean;
  /** The climb the reopened manches end on (Phase 10), or null. */
  climb: EndOutcome | null;
  /** What each player scored on the last manche, for a `lastStage` rule. */
  lastStage: Record<string, number>;
  /** The tie-break recorded with the party, if any. */
  record: TieBreakRecord | null;
  /** The table's own pick, null while the form's proposal stands. */
  picked: PlayerId[] | null;
}

/** How a corrected party comes out, and what is written with it. */
export interface CorrectedParty<P> {
  candidates: P[];
  choice: FinishedWinners;
  team: TeamCorrection | null;
  winners: PlayerId[];
  /** The scores to write, a missing one counted 0. */
  after: Record<string, number>;
  tieBreak: TieBreakRecord | null;
}

/**
 * The outcome of a corrected party. The winner is read off the corrected
 * sheet, or the climb; still level on corrected lines, the game's own rules
 * crown again from the figures the app holds — else whoever was crowned before
 * and is still in the lead stays crowned, the table's pick having the last
 * word. In teams a team wins whole, and never by a tie-break.
 */
export function correctedParty<P extends { id: PlayerId }>(
  input: CorrectionInput<P>,
): CorrectedParty<P> {
  const { scoring, seats, players, climb } = input;
  const previous = seats.filter(s => s.isWinner).map(s => s.playerId);
  const { candidates, choice } = winnerQuestion(
    scoring,
    players,
    input.leaders,
    climb === null ? null : climbVerdict(climb),
  );
  const team = correctedTeams(
    input.mode,
    seats,
    input.scoreOf,
    previous,
    scoreDirectionOf(scoring),
    climb,
  );
  const after = Object.fromEntries(
    players.map(p => [p.id, input.scoreOf(p.id) ?? 0]),
  );
  const resettled = resettledOnSheet(input, team, after);
  const winners =
    (team && teamPick(team, input.picked)) ??
    input.picked ??
    resettled?.winners ??
    correctedWinners(
      choice.asked,
      choice.preselected,
      previous,
      candidates.map(p => p.id),
    );
  const before = Object.fromEntries(seats.map(s => [s.playerId, s.score]));

  return {
    candidates,
    choice,
    team,
    winners,
    after,
    tieBreak:
      team === null
        ? correctedTieBreak(input, resettled, before, after, {
            before: previous,
            after: winners,
          })
        : null,
  };
}

/**
 * Still level, but on corrected lines: the game's own rules crown again from
 * the figures the app holds — see {@link resettledTieBreak}. Only for a classic
 * party (a climb and a team party decide their own way, and never on these
 * rules), once every score is in.
 */
function resettledOnSheet<P extends { id: PlayerId }>(
  input: CorrectionInput<P>,
  team: TeamCorrection | null,
  after: Record<string, number>,
): ReturnType<typeof resettledTieBreak> {
  const classic = team === null && input.climb === null;

  if (!classic || !input.complete) {
    return null;
  }

  return resettledTieBreak(input.record, input.scoring, after, {
    breakdowns: sheetBreakdowns(input.players, input.breakdownOf),
    lastStage: input.lastStage,
  });
}

/**
 * The tie-break to save with a corrected classic party: the one settled again
 * on the corrected sheet when there is one (kept only for the winners it
 * names), else the old one while it still describes the party. On a climb only
 * the contenders' scores tell who is level: fewer points lower down lead nothing.
 */
function correctedTieBreak<P extends { id: PlayerId }>(
  input: CorrectionInput<P>,
  resettled: ReturnType<typeof resettledTieBreak>,
  before: Record<string, number | null>,
  after: Record<string, number>,
  winners: { before: PlayerId[]; after: PlayerId[] },
): TieBreakRecord | null {
  if (resettled !== null) {
    return recordForWinners(resettled.record, winners.after);
  }

  return keptTieBreak(
    input.record,
    input.scoring,
    before,
    input.climb === null ? after : contenderScores(input.climb),
    winners.before,
    winners.after,
  );
}

/** Each player's corrected sheet line by line, for those who have one. */
function sheetBreakdowns(
  players: ReadonlyArray<{ id: PlayerId }>,
  breakdownOf: (id: PlayerId) => Record<string, number> | null,
): Record<string, Record<string, number>> {
  return Object.fromEntries(
    players.flatMap(p => {
      const breakdown = breakdownOf(p.id);

      return breakdown === null ? [] : [[p.id, breakdown]];
    }),
  );
}
