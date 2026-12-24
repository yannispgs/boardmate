import type {
  BoardgameId,
  GameId,
  GameStatsRecord,
  PlayerId,
  WinCondition,
} from "@/lib/domain";

import { seatsByTeam, teamLabel } from "./team-mode";
import { WORST_SCORES_KEPT } from "./worst-scores";

/**
 * The figures of the parties played in teams — the only place they count, as
 * they enter no individual stat. Every function here reads `mode: "teams"`
 * records only and leaves any other one aside, so a mixed list is harmless.
 *
 * A tie between teams is a win for every member of the tied teams: that is
 * how the party recorded it (`isWinner`), and that is what is read here.
 */

type TeamParty = Pick<
  GameStatsRecord,
  "gameId" | "boardgameId" | "boardgameName" | "endedAt" | "mode" | "players"
> &
  Partial<Pick<GameStatsRecord, "scoreDirection">>;

/** One player's parties in teams, and how many his team won. */
export interface TeamPlayerTally {
  playerId: PlayerId;
  name: string;
  played: number;
  won: number;
}

/** Two players who were teammates, and how their team fared together. */
export interface TeamDuo {
  /** In the order of their names. */
  members: [PlayerId, PlayerId];
  names: [string, string];
  played: number;
  won: number;
}

/** The best team total on a game, and the party it was made in. */
export interface TeamScoreRecord {
  total: number;
  /** The team's members by name, alphabetically: « Lulu », « Yannou ». */
  members: string[];
  /** The same members, by id, in the same order. */
  memberIds: PlayerId[];
  gameId: GameId;
  endedAt: string | null;
}

/** The best single score made in a party in teams on a game. */
export interface TeamIndividualRecord {
  score: number;
  player: string;
  /** The player's teammates in that party, by name: « Lulu ». */
  teammates: string;
  gameId: GameId;
  endedAt: string | null;
}

const byName = (a: string, b: string) => a.localeCompare(b, "fr");

function teamParties<T extends TeamParty>(records: readonly T[]): T[] {
  return records.filter(r => r.mode === "teams");
}

/** The parties in teams of one game, oldest first (undated ones last). */
function oldestFirst<T extends TeamParty>(
  records: readonly T[],
  boardgameId: BoardgameId,
): T[] {
  return teamParties(records)
    .filter(r => r.boardgameId === boardgameId)
    .sort((a, b) => {
      if (a.endedAt === null || b.endedAt === null) {
        return Number(a.endedAt === null) - Number(b.endedAt === null);
      }
      return a.endedAt.localeCompare(b.endedAt);
    });
}

type Seat = TeamParty["players"][number];

/** A party's seats grouped by team, team order. Seats with no team left out. */
function teamsOf(party: TeamParty): Seat[][] {
  return seatsByTeam(party.players).map(t => t.members);
}

/**
 * Whether `value` takes the record from `best` on a game won by `direction`:
 * strictly better only, so on a tie the record stays where it was.
 */
function beats(
  value: number,
  best: number,
  direction: WinCondition["type"],
): boolean {
  return direction === "lowest" ? value < best : value > best;
}

/** Every two members of a team, each pair in the order of their names. */
function teammatePairs(members: readonly Seat[]): Array<[Seat, Seat]> {
  return members.flatMap((a, i) =>
    members
      .slice(i + 1)
      .map(
        b => (byName(a.name, b.name) <= 0 ? [a, b] : [b, a]) as [Seat, Seat],
      ),
  );
}

function byNameOrder(members: TeamParty["players"]): TeamParty["players"] {
  return [...members].sort((a, b) => byName(a.name, b.name));
}

/**
 * Every player who has played in teams: parties played, and won (a tie
 * included). Most wins first, then most parties, then by name.
 */
export function teamPlayerTallies(
  records: readonly TeamParty[],
): TeamPlayerTally[] {
  const tallies = new Map<PlayerId, TeamPlayerTally>();
  for (const party of teamParties(records)) {
    for (const p of party.players) {
      const entry = tallies.get(p.playerId) ?? {
        playerId: p.playerId,
        name: p.name,
        played: 0,
        won: 0,
      };
      entry.played += 1;
      entry.won += p.isWinner ? 1 : 0;
      tallies.set(p.playerId, entry);
    }
  }
  return [...tallies.values()].sort(
    (a, b) => b.won - a.won || b.played - a.played || byName(a.name, b.name),
  );
}

/**
 * Every pair of teammates — two players in the same team of the same party;
 * in a team of three or more, every two of its members — with their parties
 * together and the ones they both won. Most wins first, then the best win
 * rate, then most parties, then by names.
 */
export function bestDuos(records: readonly TeamParty[]): TeamDuo[] {
  const duos = new Map<string, TeamDuo>();
  for (const party of teamParties(records)) {
    for (const [a, b] of teamsOf(party).flatMap(teammatePairs)) {
      const key = `${a.playerId}|${b.playerId}`;
      const entry = duos.get(key) ?? {
        members: [a.playerId, b.playerId],
        names: [a.name, b.name],
        played: 0,
        won: 0,
      };
      entry.played += 1;
      // Both flagged, as each one's own tally reads it: a duo never counts a
      // win one of its two does not.
      entry.won += a.isWinner && b.isWinner ? 1 : 0;
      duos.set(key, entry);
    }
  }
  return [...duos.values()].sort(
    (a, b) =>
      b.won - a.won ||
      b.won / b.played - a.won / a.played ||
      b.played - a.played ||
      byName(teamLabel(a.names), teamLabel(b.names)),
  );
}

/**
 * The best team total of a game's parties in teams: the highest (« Plus grand
 * score d'équipe »), or the lowest on a game won by the lowest (« Meilleur
 * score d'équipe »). A team none of whose members was scored has no total. On
 * a tie, the oldest party keeps the record. Null with no such party.
 */
export function teamScoreRecord(
  records: readonly TeamParty[],
  boardgameId: BoardgameId,
  direction: WinCondition["type"] = "highest",
): TeamScoreRecord | null {
  let best: TeamScoreRecord | null = null;
  for (const party of oldestFirst(records, boardgameId)) {
    for (const members of teamsOf(party)) {
      const scores = members.flatMap(m => (m.score === null ? [] : [m.score]));
      if (scores.length === 0) {
        continue;
      }
      const total = scores.reduce((sum, score) => sum + score, 0);
      if (best === null || beats(total, best.total, direction)) {
        const ordered = byNameOrder(members);
        best = {
          total,
          members: ordered.map(m => m.name),
          memberIds: ordered.map(m => m.playerId),
          gameId: party.gameId,
          endedAt: party.endedAt,
        };
      }
    }
  }
  return best;
}

/**
 * The best single score made in one of a game's parties in teams, with the
 * teammates it was made with: the highest (« Plus grand score individuel en équipe »),
 * or the lowest on a game won by the lowest (« Meilleur score individuel en
 * équipe »). On a tie, the oldest party keeps the record. Null with no such
 * party.
 */
export function teamIndividualRecord(
  records: readonly TeamParty[],
  boardgameId: BoardgameId,
  direction: WinCondition["type"] = "highest",
): TeamIndividualRecord | null {
  let best: TeamIndividualRecord | null = null;
  for (const party of oldestFirst(records, boardgameId)) {
    for (const members of teamsOf(party)) {
      for (const m of members) {
        if (
          m.score === null ||
          (best !== null && !beats(m.score, best.score, direction))
        ) {
          continue;
        }
        best = {
          score: m.score,
          player: m.name,
          teammates: teamLabel(members.filter(o => o !== m).map(o => o.name)),
          gameId: party.gameId,
          endedAt: party.endedAt,
        };
      }
    }
  }
  return best;
}

/** Each game played in teams with its best team score, by game name. */
export function bestTeamScores(records: readonly TeamParty[]): Array<{
  boardgameId: BoardgameId;
  boardgameName: string;
  record: TeamScoreRecord;
}> {
  const games = new Map<BoardgameId, TeamParty>();
  for (const party of teamParties(records)) {
    games.set(party.boardgameId, party);
  }

  return [...games.values()]
    .flatMap(({ boardgameId, boardgameName, scoreDirection }) => {
      const record = teamScoreRecord(records, boardgameId, scoreDirection);

      return record === null ? [] : [{ boardgameId, boardgameName, record }];
    })
    .sort((a, b) => byName(a.boardgameName, b.boardgameName));
}

/** How many duos the section ranks: a podium, like the other lists of /stats. */
export const DUOS_KEPT = WORST_SCORES_KEPT;

/** What the « En équipe » section shows. */
export interface TeamStatsView {
  tallies: TeamPlayerTally[];
  /** The best ones, at most {@link DUOS_KEPT}. */
  duos: TeamDuo[];
  scores: ReturnType<typeof bestTeamScores>;
  /**
   * Why there is no line to show: no party in teams on the games kept
   * (`games`), or none of the players picked played one (`players`). Null
   * when there are lines.
   */
  empty: "games" | "players" | null;
}

/**
 * The « En équipe » section, narrowed as the Joueurs tab narrows its ranking:
 * the games unticked in « Jeux pris en compte » (`dropped`) leave it whole,
 * and with players picked in the presence filter, only their own lines stay,
 * with the duos and best team scores that count at least one of them. Nobody
 * picked and nothing unticked: everything.
 */
function emptyBecause(lines: number, parties: number): TeamStatsView["empty"] {
  if (lines > 0) {
    return null;
  }

  return parties === 0 ? "games" : "players";
}

export function teamStatsFor(
  allRecords: readonly TeamParty[],
  picked: readonly PlayerId[],
  dropped: readonly BoardgameId[] = [],
): TeamStatsView {
  const records = allRecords.filter(r => !dropped.includes(r.boardgameId));
  const kept = (ids: readonly PlayerId[]) =>
    picked.length === 0 || ids.some(id => picked.includes(id));

  const tallies = teamPlayerTallies(records).filter(t => kept([t.playerId]));

  return {
    tallies,
    duos: bestDuos(records)
      .filter(d => kept(d.members))
      .slice(0, DUOS_KEPT),
    scores: bestTeamScores(records).filter(s => kept(s.record.memberIds)),
    empty: emptyBecause(tallies.length, teamParties(records).length),
  };
}

/**
 * What the stats page has to show: nothing yet, only the parties in teams (no
 * individual stat, so no tab), or the whole of it.
 */
export function statsContent(
  classicCount: number,
  teamCount: number,
): "empty" | "teamsOnly" | "full" {
  if (classicCount > 0) {
    return "full";
  }
  return teamCount > 0 ? "teamsOnly" : "empty";
}
