import type {
  GameMode,
  PlayerId,
  TeamFormat,
  WinCondition,
} from "@/lib/domain";

/** Totals of one team once the scores are in. */
export interface TeamTotal {
  team: number;
  members: PlayerId[];
  total: number;
}

/**
 * The team format a game of `playerCount` players can use, or null when the
 * game has none for that count.
 */
export function formatFor(
  formats: TeamFormat[] | null,
  playerCount: number,
): TeamFormat | null {
  return formats?.find(f => f.players === playerCount) ?? null;
}

/**
 * Whether `teams` (one team number per player) fits the format: every team
 * 1..`format.teams` has exactly `players / teams` members.
 */
export function teamsAreValid(format: TeamFormat, teams: number[]): boolean {
  if (teams.length !== format.players) {
    return false;
  }
  const size = format.players / format.teams;
  for (let team = 1; team <= format.teams; team++) {
    if (teams.filter(t => t === team).length !== size) {
      return false;
    }
  }
  return teams.every(t => Number.isInteger(t) && t >= 1 && t <= format.teams);
}

/**
 * Reseats players so teams alternate around the table: team 1's first member,
 * team 2's first member, … then each team's next member, keeping each team's
 * internal order. Throws when the teams are not of equal size (callers check
 * with {@link teamsAreValid} first).
 */
export function alternateSeats(
  playerIds: PlayerId[],
  teams: number[],
): { playerIds: PlayerId[]; teams: number[] } {
  const numbers = [...new Set(teams)].sort((a, b) => a - b);
  const queues = numbers.map(team =>
    playerIds.filter((_, i) => teams[i] === team),
  );
  const size = Math.max(0, ...queues.map(q => q.length));
  if (queues.some(q => q.length !== size)) {
    throw new Error("alternateSeats: teams must be of equal size");
  }
  const seated: PlayerId[] = [];
  const seatedTeams: number[] = [];
  for (let round = 0; round < size; round++) {
    queues.forEach((queue, q) => {
      if (round < queue.length) {
        seated.push(queue[round]);
        seatedTeams.push(numbers[q]);
      }
    });
  }
  return { playerIds: seated, teams: seatedTeams };
}

/** Whether no two neighbours around the table (cyclically) share a team. */
export function isAlternating(teams: number[]): boolean {
  if (teams.length < 2) {
    return true;
  }
  return teams.every((t, i) => t !== teams[(i + 1) % teams.length]);
}

/** The seats turned so that the one at index `first` comes first. */
export function rotateSeats<T>(seats: T[], first: number): T[] {
  if (seats.length === 0) {
    return [];
  }
  const shift = ((first % seats.length) + seats.length) % seats.length;
  return [...seats.slice(shift), ...seats.slice(0, shift)];
}

/** Each team's members and summed score, sorted by team; no score counts 0. */
export function teamTotals(
  players: Array<{ playerId: PlayerId; team: number; score: number | null }>,
): TeamTotal[] {
  const byTeam = new Map<number, TeamTotal>();
  for (const p of players) {
    const entry = byTeam.get(p.team) ?? { team: p.team, members: [], total: 0 };
    entry.members.push(p.playerId);
    entry.total += p.score ?? 0;
    byTeam.set(p.team, entry);
  }
  return [...byTeam.values()].sort((a, b) => a.team - b.team);
}

/** Every member of the best team(s); tied teams all win. */
export function teamWinners(
  totals: TeamTotal[],
  direction: WinCondition["type"],
): PlayerId[] {
  if (totals.length === 0) {
    return [];
  }
  const values = totals.map(t => t.total);
  const best =
    direction === "lowest" ? Math.min(...values) : Math.max(...values);
  return totals.filter(t => t.total === best).flatMap(t => t.members);
}

/** A team designated by its members: "Lulu + Yannou". */
export function teamLabel(memberNames: string[]): string {
  return memberNames.join(" + ");
}

/** Splits records by game mode, losing none. */
export function splitByMode<T extends { mode: GameMode }>(
  records: T[],
): { individual: T[]; teams: T[] } {
  return {
    individual: records.filter(r => r.mode !== "teams"),
    teams: records.filter(r => r.mode === "teams"),
  };
}
