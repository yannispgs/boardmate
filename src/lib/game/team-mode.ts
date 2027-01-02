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

/** The fewest players a team may have: one alone is no team. */
export const MIN_TEAM_SIZE = 2;

/**
 * Whether a format holds at a table of `playerCount`: within its player counts
 * and, unless its teams may be uneven, a count that splits into equal teams.
 */
function covers(format: TeamFormat, playerCount: number): boolean {
  return (
    playerCount >= format.players &&
    playerCount <= (format.maxPlayers ?? format.players) &&
    (format.uneven === true || playerCount % format.teams === 0)
  );
}

/**
 * The team format a game of `playerCount` players can use, or null when the
 * game has none for that count.
 */
export function formatFor(
  formats: readonly TeamFormat[] | null,
  playerCount: number,
): TeamFormat | null {
  return formats?.find(f => covers(f, playerCount)) ?? null;
}

/**
 * Whether a game is never played everyone for himself: every table its box
 * allows is one it only plays in teams at (Code Names, four to twelve).
 */
export function playsOnlyInTeams(
  game: Readonly<{
    minPlayers: number | null;
    maxPlayers: number | null;
    teamFormats: readonly TeamFormat[] | null;
  }>,
): boolean {
  const { minPlayers: min, maxPlayers: max, teamFormats } = game;

  if (min === null || max === null || max < min) {
    return false;
  }

  for (let count = min; count <= max; count++) {
    if (!formatFor(teamFormats, count)?.teamsOnly) {
      return false;
    }
  }

  return true;
}

/**
 * The first player count that two formats share, each given as its lowest and
 * highest count, or null when they all stand apart. A game offers one format
 * per player count ({@link formatFor} takes the first), so a second one for the
 * same count would never be offered.
 */
export function sharedPlayerCount(
  ranges: ReadonlyArray<readonly [min: number, max: number]>,
): number | null {
  for (const [i, [min, max]] of ranges.entries()) {
    const other = ranges
      .slice(i + 1)
      .find(([from, to]) => from <= max && min <= to);

    if (other !== undefined) {
      return Math.max(min, other[0]);
    }
  }

  return null;
}

/** How many players each team 1..`teamCount` has, in team order. */
function teamSizes(
  teams: ReadonlyArray<number | null>,
  teamCount: number,
): number[] {
  return Array.from(
    { length: teamCount },
    (_, i) => teams.filter(t => t === i + 1).length,
  );
}

/**
 * Whether `teams` (one team number per player) fits the format: everybody on a
 * team 1..`format.teams`, each of them of one size — or, when they may be
 * uneven, of {@link MIN_TEAM_SIZE} players at the least.
 */
export function teamsAreValid(format: TeamFormat, teams: number[]): boolean {
  if (!covers(format, teams.length)) {
    return false;
  }

  const sizes = teamSizes(teams, format.teams);

  // A player on a team the format does not have is in none of the sizes.
  if (sizes.reduce((sum, size) => sum + size, 0) !== teams.length) {
    return false;
  }

  return format.uneven === true
    ? sizes.every(size => size >= MIN_TEAM_SIZE)
    : sizes.every(size => size === teams.length / format.teams);
}

/** What a table whose teams don't fit its format is told. */
export function teamSizeRule(format: Pick<TeamFormat, "uneven">): string {
  return format.uneven === true
    ? `Au moins ${MIN_TEAM_SIZE} joueurs par équipe.`
    : "Les équipes doivent être de même taille.";
}

/**
 * Whether the format seats its teams turn about. Uneven teams never are: two
 * against three can't alternate.
 */
export function seatsTurnAbout(format: TeamFormat): boolean {
  return format.alternateSeats && format.uneven !== true;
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

/**
 * Teams dealt round the table in seat order: 1, 2, …, 1, 2, … — so never more
 * than one player apart, whatever the count.
 */
export function dealtTeams(playerCount: number, teamCount: number): number[] {
  return Array.from({ length: playerCount }, (_, i) => (i % teamCount) + 1);
}

/** The team a tap moves a player on to: the next one, round to the first. */
export function nextTeam(team: number, teamCount: number): number {
  return (team % teamCount) + 1;
}

/**
 * A table's teams made whole when players came or went: everybody stays where
 * he was as far as possible, a seat on no team (null) joins the smallest one,
 * and the last seated of the largest team moves over while the sizes don't
 * hold: two teams more than one player apart, or — when they may be uneven — a
 * team short of {@link MIN_TEAM_SIZE}.
 */
export function refilledTeams(
  teams: ReadonlyArray<number | null>,
  { teams: teamCount, uneven }: Pick<TeamFormat, "teams" | "uneven">,
): number[] {
  const filled = [...teams];
  const smallest = () => {
    const sizes = teamSizes(filled, teamCount);

    return sizes.indexOf(Math.min(...sizes)) + 1;
  };

  teams.forEach((team, seat) => {
    if (team === null || team > teamCount) {
      filled[seat] = null;
    }
  });
  filled.forEach((team, seat) => {
    if (team === null) {
      filled[seat] = smallest();
    }
  });

  const hold = (sizes: number[]) =>
    Math.max(...sizes) - Math.min(...sizes) <= 1 ||
    (uneven === true && Math.min(...sizes) >= MIN_TEAM_SIZE);
  let sizes = teamSizes(filled, teamCount);

  while (!hold(sizes)) {
    const largest = sizes.indexOf(Math.max(...sizes)) + 1;

    filled[filled.lastIndexOf(largest)] = smallest();
    sizes = teamSizes(filled, teamCount);
  }

  return filled as number[];
}

/**
 * Teams drawn at random, one number per seat, never more than one player
 * apart. `rand` returns a fraction in [0, 1) and is injectable for tests.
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
  if (seatingAllowed(format, teams)) {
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
    !seatsTurnAbout(format) ||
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
