import type {
  BoardgameId,
  GameId,
  GameStatsRecord,
  PlayerId,
} from "@/lib/domain";

import { teamLabel } from "./team-mode";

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
>;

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
  gameId: GameId;
  endedAt: string | null;
}

/** The best single score made in a party in teams on a game. */
export interface TeamIndividualRecord {
  score: number;
  player: string;
  /** The team it was made in: « Lulu + Yannou ». */
  team: string;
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

/** A party's seats grouped by team, team order. Seats with no team left out. */
function teamsOf(party: TeamParty): TeamParty["players"][] {
  const byTeam = new Map<number, TeamParty["players"]>();
  for (const p of party.players) {
    if (p.team === null) {
      continue;
    }
    byTeam.set(p.team, [...(byTeam.get(p.team) ?? []), p]);
  }
  return [...byTeam.entries()].sort(([a], [b]) => a - b).map(([, m]) => m);
}

function sortedNames(members: TeamParty["players"]): string[] {
  return members.map(m => m.name).sort(byName);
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
 * together and the ones their team won. Most wins first, then the best win
 * rate, then most parties, then by names.
 */
export function bestDuos(records: readonly TeamParty[]): TeamDuo[] {
  const duos = new Map<string, TeamDuo>();
  for (const party of teamParties(records)) {
    for (const members of teamsOf(party)) {
      const won = members.some(m => m.isWinner);
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const pair = [members[i], members[j]].sort((a, b) =>
            byName(a.name, b.name),
          );
          const key = pair.map(p => p.playerId).join("|");
          const entry = duos.get(key) ?? {
            members: [pair[0].playerId, pair[1].playerId],
            names: [pair[0].name, pair[1].name],
            played: 0,
            won: 0,
          };
          entry.played += 1;
          entry.won += won ? 1 : 0;
          duos.set(key, entry);
        }
      }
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
 * « Plus grand score d'équipe » on a game: the highest team total of its
 * parties in teams. A team none of whose members was scored has no total. On
 * a tie, the oldest party keeps the record. Null with no such party.
 */
export function teamScoreRecord(
  records: readonly TeamParty[],
  boardgameId: BoardgameId,
): TeamScoreRecord | null {
  let best: TeamScoreRecord | null = null;
  for (const party of oldestFirst(records, boardgameId)) {
    for (const members of teamsOf(party)) {
      const scored = members.filter(m => m.score !== null);
      if (scored.length === 0) {
        continue;
      }
      const total = scored.reduce((sum, m) => sum + (m.score ?? 0), 0);
      if (best === null || total > best.total) {
        best = {
          total,
          members: sortedNames(members),
          gameId: party.gameId,
          endedAt: party.endedAt,
        };
      }
    }
  }
  return best;
}

/**
 * « Plus grand score individuel en équipe » on a game: the highest single
 * score made in one of its parties in teams, with the team it was made in. On
 * a tie, the oldest party keeps the record. Null with no such party.
 */
export function teamIndividualRecord(
  records: readonly TeamParty[],
  boardgameId: BoardgameId,
): TeamIndividualRecord | null {
  let best: TeamIndividualRecord | null = null;
  for (const party of oldestFirst(records, boardgameId)) {
    for (const members of teamsOf(party)) {
      for (const m of members) {
        if (m.score === null || (best !== null && m.score <= best.score)) {
          continue;
        }
        best = {
          score: m.score,
          player: m.name,
          team: teamLabel(sortedNames(members)),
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
  const games = new Map<BoardgameId, string>();
  for (const party of teamParties(records)) {
    games.set(party.boardgameId, party.boardgameName);
  }
  return [...games.entries()]
    .flatMap(([boardgameId, boardgameName]) => {
      const record = teamScoreRecord(records, boardgameId);
      return record === null ? [] : [{ boardgameId, boardgameName, record }];
    })
    .sort((a, b) => byName(a.boardgameName, b.boardgameName));
}
