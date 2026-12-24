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
 * The first player count that two formats share, or null when each has its
 * own. A game offers one format per player count ({@link formatFor} takes the
 * first), so a second one for the same count would never be offered.
 */
export function repeatedPlayerCount(counts: readonly number[]): number | null {
  return counts.find((count, i) => counts.includes(count, i + 1)) ?? null;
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
  // Every queue holds `size` players (checked above): each round seats one
  // player of each team.
  for (let round = 0; round < size; round++) {
    queues.forEach((queue, q) => {
      seated.push(queue[round]);
      seatedTeams.push(numbers[q]);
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

/** One team of a party: its number and its seats, in seat order. */
export interface SeatedTeam<T> {
  team: number;
  members: T[];
}

/**
 * A party's seats grouped by team, sorted by team number, each team keeping
 * its seat order. Seats with no team are left out.
 */
export function seatsByTeam<T extends { team: number | null }>(
  seats: readonly T[],
): SeatedTeam<T>[] {
  const byTeam = new Map<number, T[]>();
  for (const seat of seats) {
    if (seat.team === null) {
      continue;
    }
    byTeam.set(seat.team, [...(byTeam.get(seat.team) ?? []), seat]);
  }

  return [...byTeam.entries()]
    .sort(([a], [b]) => a - b)
    .map(([team, members]) => ({ team, members }));
}

/** Each team's members and summed score, sorted by team; no score counts 0. */
export function teamTotals(
  players: Array<{ playerId: PlayerId; team: number; score: number | null }>,
): TeamTotal[] {
  return seatsByTeam(players).map(({ team, members }) => ({
    team,
    members: members.map(m => m.playerId),
    total: members.reduce((sum, m) => sum + (m.score ?? 0), 0),
  }));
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

/** A team's totals with its place, 1 for the best; level teams share it. */
export interface RankedTeam extends TeamTotal {
  rank: number;
}

/**
 * The teams best first (whichever end the game calls best), level teams
 * sharing a place (1, 2, 2, 4) and keeping their team order.
 */
export function rankTeams(
  totals: TeamTotal[],
  direction: WinCondition["type"],
): RankedTeam[] {
  const better = (a: number, b: number) =>
    direction === "lowest" ? a < b : a > b;
  const order = (a: TeamTotal, b: TeamTotal) => {
    if (a.total === b.total) {
      return a.team - b.team;
    }

    return better(a.total, b.total) ? -1 : 1;
  };
  const sorted = [...totals].sort(order);

  return sorted.map(t => ({
    ...t,
    rank: 1 + totals.filter(o => better(o.total, t.total)).length,
  }));
}

/**
 * The teams of a party already recorded, placed by who was crowned: the
 * winners' team(s) share the first place, the others follow in their ranked
 * order. Undefined in, undefined out.
 */
export function placedTeams(
  ranked: RankedTeam[],
  winners: readonly PlayerId[],
): RankedTeam[];
export function placedTeams(
  ranked: RankedTeam[] | undefined,
  winners: readonly PlayerId[],
): RankedTeam[] | undefined;
export function placedTeams(
  ranked: RankedTeam[] | undefined,
  winners: readonly PlayerId[],
): RankedTeam[] | undefined {
  if (ranked === undefined) {
    return undefined;
  }

  const won = (t: TeamTotal) => t.members.some(id => winners.includes(id));
  const winning = ranked.filter(won);
  const others = ranked.filter(t => !won(t));

  return [
    ...winning.map(t => ({ ...t, rank: 1 })),
    ...others.map(t => ({
      ...t,
      rank: 1 + winning.length + others.filter(o => o.rank < t.rank).length,
    })),
  ];
}

/**
 * Every member of each team one of `picked` plays in, in seat order: a team
 * wins whole, and picking from every team is a shared win.
 */
export function wholeTeams(
  picked: readonly PlayerId[],
  seats: ReadonlyArray<{ playerId: PlayerId; team: number | null }>,
): PlayerId[] {
  const teams = new Set(
    seats.filter(s => picked.includes(s.playerId)).map(s => s.team),
  );

  return seats
    .filter(s => s.team !== null && teams.has(s.team))
    .map(s => s.playerId);
}

/**
 * A team designated by its members, alphabetically (French order): "Lulu +
 * Yannou", wherever they sat. One rule on every screen, and the only one that
 * names a team the same way from one party to the next.
 */
export function teamLabel(memberNames: readonly string[]): string {
  return [...memberNames].sort((a, b) => a.localeCompare(b, "fr")).join(" + ");
}

/** A team of a recorded party, as a list of parties shows it. */
export interface ListedTeam {
  team: number;
  /** Its members by name, as {@link teamLabel} names them: "Lulu + Yannou". */
  label: string;
  /** Its members' summed score, null when none of them was scored. */
  total: number | null;
  won: boolean;
}

/**
 * The teams of a recorded party, by team number: who was in each, its total
 * and whether it won. Seats with no team are left out.
 */
export function listedTeams(
  players: ReadonlyArray<{
    name: string;
    team: number | null;
    score: number | null;
    isWinner: boolean;
  }>,
): ListedTeam[] {
  return seatsByTeam(players).map(({ team, members }) => {
    const scores = members.flatMap(m => (m.score === null ? [] : [m.score]));

    return {
      team,
      label: teamLabel(members.map(m => m.name)),
      total: scores.length === 0 ? null : scores.reduce((a, b) => a + b, 0),
      won: members.some(m => m.isWinner),
    };
  });
}

/** Splits records by game mode, losing none. */
export function splitByMode<T extends { mode: GameMode }>(
  records: readonly T[],
): { individual: T[]; teams: T[] } {
  return {
    individual: records.filter(r => r.mode !== "teams"),
    teams: records.filter(r => r.mode === "teams"),
  };
}

/** Teams dealt round the table in seat order: 1, 2, …, 1, 2, … */
export function dealtTeams(playerCount: number, teamCount: number): number[] {
  return Array.from({ length: playerCount }, (_, i) => (i % teamCount) + 1);
}

/** The team a tap moves a player on to: the next one, round to the first. */
export function nextTeam(team: number, teamCount: number): number {
  return (team % teamCount) + 1;
}

/**
 * Teams of equal size drawn at random, one number per seat. `rand` returns a
 * fraction in [0, 1) and is injectable for tests.
 */
export function shuffledTeams(
  playerCount: number,
  teamCount: number,
  rand: () => number = Math.random,
): number[] {
  const teams = dealtTeams(playerCount, teamCount);
  for (let i = teams.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [teams[i], teams[j]] = [teams[j], teams[i]];
  }
  return teams;
}

/**
 * The seats once the teams are known: reseated turn about when the format
 * asks for it, the teams are valid and teammates still sit side by side. An
 * order that already alternates is kept as it is, so the first player drawn
 * stays first.
 */
export function seatForTeams(
  format: TeamFormat,
  playerIds: PlayerId[],
  teams: number[],
): { playerIds: PlayerId[]; teams: number[] } {
  if (
    !format.alternateSeats ||
    !teamsAreValid(format, teams) ||
    isAlternating(teams)
  ) {
    return { playerIds, teams };
  }
  return alternateSeats(playerIds, teams);
}

/**
 * Whether the table may take `teams` in this seat order: anything in a format
 * that does not seat the teams turn about, else only an alternating order
 * once the teams are complete.
 */
export function seatingAllowed(format: TeamFormat, teams: number[]): boolean {
  return (
    !format.alternateSeats ||
    !teamsAreValid(format, teams) ||
    isAlternating(teams)
  );
}

/** What the seat order panel answers an order that seats teammates together. */
export const SEATS_MUST_ALTERNATE =
  "Les coéquipiers doivent rester en alternance autour de la table.";

/**
 * Why a party under way may not be reseated in this order (one team per seat,
 * null in a classic party), or null when it may: a format that seats the teams
 * turn about only takes an order that still alternates — a rotation of the
 * table, say — whatever else the panel lets the table move.
 */
export function seatOrderRefusal(
  teams: ReadonlyArray<number | null>,
  alternate: boolean,
): string | null {
  if (!alternate || teams.includes(null)) {
    return null;
  }

  return isAlternating(teams as number[]) ? null : SEATS_MUST_ALTERNATE;
}

/**
 * The item with its « Rappel en mode équipe » set to `note`, as typed. An empty
 * note leaves the key out altogether. The editor passes what is being typed;
 * the form trims it once, on save.
 */
export function withTeamNote<T extends { teamNote?: string }>(
  item: T,
  note: string,
): T {
  const { teamNote: _previous, ...rest } = item;

  return (note === "" ? rest : { ...rest, teamNote: note }) as T;
}
