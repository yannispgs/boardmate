import type {
  BoardgameId,
  ConfigId,
  ConfigValues,
  ExtensionScenarioId,
  FieldSpec,
  Game,
  GameId,
  GameListItem,
  GameMode,
  GamePlayer,
  GameSessionId,
  GameStatsRecord,
  GameStatus,
  GameTurn,
  GameTurnId,
  Player,
  PlayerId,
  PopulatedGame,
  ScoringSpec,
  StageGoalRecord,
  StageSpec,
  TieBreakRecord,
} from "@/lib/domain";
import {
  composeScoring,
  orderPlayed,
  playedExtensions,
} from "@/lib/game/extensions";
import { ladderFixedOn } from "@/lib/game/ladder";
import { draftingOn } from "@/lib/game/phase";
import { scoreDirectionOf } from "@/lib/game/scoring";
import { stageHoldSeconds } from "@/lib/game/stage";
import { turnScheduleFrom } from "@/lib/game/turn-schedule";
import type { PlayedWith } from "@/lib/game/win-target";
import { resolveWinTarget } from "@/lib/game/win-target";
import type { Database } from "@/lib/supabase/database.types";
import { toBoardgame } from "@/lib/supabase/repositories/boardgames";
import { toConfig } from "@/lib/supabase/repositories/configs";
import { toExtension } from "@/lib/supabase/repositories/extensions";
import { toPlayer } from "@/lib/supabase/repositories/players";

/*
 * The game repository's rows and what they map to. Pure: nothing here reads
 * the database, so every fallback below is unit-tested on a row built by hand.
 */

/** A row of `games` as the database returns it. */
export type GameRow = Database["public"]["Tables"]["games"]["Row"];
type BoardgameRow = Database["public"]["Tables"]["boardgames"]["Row"];
type ConfigRow = Database["public"]["Tables"]["configs"]["Row"];
type PlayerRow = Database["public"]["Tables"]["players"]["Row"];
type GameTurnRow = Database["public"]["Tables"]["game_turns"]["Row"];
type ExtensionRow = Database["public"]["Tables"]["extensions"]["Row"];
type ScenarioRow = Database["public"]["Tables"]["extension_scenarios"]["Row"];

/** A `games` row read into the domain `Game`, with its fallbacks for absent columns. */
export function toGame(row: GameRow): Game {
  return {
    id: row.id as GameId,
    sessionId: row.session_id as GameSessionId,
    boardgameId: row.boardgame_id as BoardgameId,
    configId: (row.config_id as ConfigId | null) ?? null,
    configValues: (row.config_values as ConfigValues | null) ?? null,
    status: row.status as GameStatus,
    mode: row.mode as GameMode,
    round: row.round,
    turn: row.turn,
    stage: row.stage,
    // `?? 0` guards a backend without the column yet.
    phase: row.phase ?? 0,
    // Defensive `?? null`: the cast value is already nullable.
    currentPlayerId: (row.current_player_id as PlayerId | null) ?? null,
    startedAt: row.started_at,
    // `?? null` guards a backend without the column yet.
    playStartedAt: row.play_started_at ?? null,
    endedAt: row.ended_at,
    tieBreak: (row.tie_break as TieBreakRecord | null) ?? null,
  };
}

/**
 * Shape returned by the games-list select (game + its participants, with the
 * player name embedded).
 */
export type GameListRow = GameRow & {
  game_players: Array<{
    seat_order: number;
    is_winner: boolean;
    score: number | null;
    team: number | null;
    player: { id: string; name: string };
  }>;
  game_extensions: Array<{
    extension: { name: string; sort_order: number };
    scenario: { name: string } | null;
  }>;
};

/** A row of the party list (`LIST_SELECT`): the game, its players and its extensions. */
export function toGameListItem(row: GameListRow): GameListItem {
  const players = [...row.game_players]
    .sort((a, b) => a.seat_order - b.seat_order)
    .map(gp => ({
      id: gp.player.id as PlayerId,
      name: gp.player.name,
      isWinner: gp.is_winner,
      score: gp.score,
      team: gp.team,
    }));
  // Only the two names are pulled here: the list says what a game was played
  // with, it doesn't replay what the extension did to it.
  const extensions = orderPlayed(
    row.game_extensions.map(ge => ({
      name: ge.extension.name,
      scenarioName: ge.scenario?.name ?? null,
      sortOrder: ge.extension.sort_order,
    })),
  );

  return { ...toGame(row), players, extensions };
}

/** A `game_turns` row read into the domain `GameTurn`. */
export function toGameTurn(row: GameTurnRow): GameTurn {
  return {
    id: row.id as GameTurnId,
    gameId: row.game_id as GameId,
    // Null for a simultaneous round (no single owner).
    playerId: (row.player_id as PlayerId | null) ?? null,
    // `?? null` / `?? 0` guard a backend without the column yet.
    blockedById: (row.blocked_by_player_id as PlayerId | null) ?? null,
    waitedS: row.waited_s ?? 0,
    round: row.round,
    turnNo: row.turn_no,
    // Null on every lap-based game, which has no generation to record.
    stage: row.stage,
    durationS: row.duration_s,
    // `?? 0` guards a not-yet-migrated backend that omits the pause/overtime
    // columns, so stats never see NaN.
    pauseCount: row.pause_count ?? 0,
    pauseDurationS: row.pause_duration_s ?? 0,
    overtimeS: row.overtime_s ?? 0,
  };
}

/** Shape returned by the lightweight `listStats` select (one row per ended game). */
export type StatsRow = {
  id: string;
  boardgame_id: string;
  ended_at: string | null;
  round: number;
  mode: string;
  config_values: unknown;
  boardgame: {
    name: string;
    kind: string;
    dice: unknown;
    end_camps?: unknown;
    scoring: unknown;
    stages: unknown;
    config_templates: { fields: unknown } | null;
  } | null;
  config: { values: unknown } | null;
  game_extensions: Array<{
    scenario_id: string | null;
    extension: ExtensionRow & { extension_scenarios: ScenarioRow[] };
  }>;
  game_players: Array<{
    player_id: string;
    seat_order: number;
    is_winner: boolean;
    score: number | null;
    score_breakdown: Record<string, number> | null;
    team: number | null;
    player: { name: string } | null;
  }>;
  game_turns: Array<{
    player_id: string;
    round: number;
    duration_s: number;
    pause_duration_s: number | null;
    overtime_s: number | null;
  }>;
  dice_rolls: Array<{ value: number; created_at: string }>;
  game_stages: Array<{
    stage: number;
    goal_key: string;
    goal_params: Record<string, string> | null;
  }>;
  game_stage_scores: Array<{
    stage: number;
    player_id: string;
    points: number;
    cleared: boolean;
    hedged: boolean;
  }>;
  game_phases: Array<{
    stage: number;
    phase_key: string;
    duration_s: number;
    laps: number | null;
  }>;
};

/**
 * The manches of a finished game, each carrying what was scored on its tile.
 * Joined here rather than in the stats layer: the two tables are always read
 * together and nothing downstream has any use for one without the other.
 */
function toStageGoals(row: StatsRow): StageGoalRecord[] {
  return [...row.game_stages]
    .sort((a, b) => a.stage - b.stage)
    .map(stage => ({
      stage: stage.stage,
      goalKey: stage.goal_key,
      // `?? {}` guards a row written before the column existed.
      goalParams: stage.goal_params ?? {},
      points: row.game_stage_scores
        .filter(score => score.stage === stage.stage)
        .map(score => ({
          playerId: score.player_id as PlayerId,
          points: score.points,
        })),
    }));
}

/** The config a stats row was played with, and the template it fills in. */
function statsConfig(row: StatsRow): {
  fields: FieldSpec[];
  values: ConfigValues | null;
} {
  return {
    fields: (row.boardgame?.config_templates?.fields ??
      []) as unknown as FieldSpec[],
    values:
      (row.config_values as ConfigValues | null) ??
      (row.config?.values as ConfigValues | null) ??
      null,
  };
}

/**
 * What a finished party was raced to, resolved exactly as the party itself
 * resolved it while it was being played: the game's own snapshot of its config
 * wins over the source config, a scenario's target wins over both, and the
 * options switched on raise the lot.
 *
 * Read here rather than in the stats layer because it takes four joined rows to
 * answer, and none of them means anything downstream on its own.
 */
function toWinThreshold(row: StatsRow, played: PlayedWith[]): number | null {
  const scoring = row.boardgame?.scoring as ScoringSpec | null | undefined;
  const { fields, values } = statsConfig(row);

  return resolveWinTarget(scoring?.stopCondition, fields, values, played);
}

/** A row of the statistics query (`STATS_SELECT`) read into what the stats pages compute on. */
export function toStatsRecord(row: StatsRow): GameStatsRecord {
  // Whole extensions, not just their names: the target a scenario imposes and
  // the points an extension adds to it are both read off these rows.
  const played = row.game_extensions.map(ge => ({
    ...toExtension(ge.extension),
    scenarioId: ge.scenario_id as ExtensionScenarioId | null,
  }));

  return {
    gameId: row.id as GameId,
    boardgameId: row.boardgame_id as BoardgameId,
    // `?? ""` guards a boardgame row that can't be missing (FK).
    boardgameName: row.boardgame?.name ?? "",
    dice: (row.boardgame?.dice as GameStatsRecord["dice"]) ?? null,
    endedAt: row.ended_at,
    rounds: row.round,
    winThreshold: toWinThreshold(row, played),
    extensions: playedExtensions(played),
    mode: row.mode as GameMode,
    cooperative: row.boardgame?.kind === "cooperative",
    camps: Boolean(row.boardgame?.end_camps),
    scoreDirection: scoreDirectionOf(
      (row.boardgame?.scoring as ScoringSpec | null | undefined) ?? null,
    ),
    ladderFixed: ladderFixedOn(
      (row.boardgame?.stages as StageSpec | null | undefined) ?? null,
      statsConfig(row).values,
      statsConfig(row).fields,
    ),
    players: row.game_players.map(gp => ({
      playerId: gp.player_id as PlayerId,
      // `?? "?"` guards a player row that can't be missing (FK).
      name: gp.player?.name ?? "?",
      seatOrder: gp.seat_order,
      isWinner: gp.is_winner,
      score: gp.score,
      scoreBreakdown: gp.score_breakdown ?? null,
      team: gp.team,
    })),
    turns: row.game_turns.map(t => ({
      playerId: t.player_id as PlayerId,
      round: t.round,
      durationS: t.duration_s,
      // `?? 0` guards a not-yet-migrated backend missing the columns.
      pauseDurationS: t.pause_duration_s ?? 0,
      overtimeS: t.overtime_s ?? 0,
    })),
    diceRolls: [...row.dice_rolls]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(d => d.value),
    stageGoals: toStageGoals(row),
    stageScores: [...row.game_stage_scores]
      .sort((a, b) => a.stage - b.stage)
      .map(score => ({
        stage: score.stage,
        playerId: score.player_id as PlayerId,
        points: score.points,
        cleared: score.cleared,
        hedged: score.hedged,
      })),
    phaseTimes: row.game_phases.map(p => ({
      stage: p.stage,
      phaseKey: p.phase_key,
      durationS: p.duration_s,
      laps: p.laps,
    })),
  };
}

/** Shape returned by the nested `getPopulated` select. */
export type PopulatedRow = GameRow & {
  // The boardgame plus its config template's fields (for the win threshold's
  // default). One-to-one relation → PostgREST embeds a single object (or null).
  boardgame: BoardgameRow & { config_templates: { fields: unknown } | null };
  config: ConfigRow | null;
  game_players: Array<{
    game_id: string;
    player_id: string;
    seat_order: number;
    is_winner: boolean;
    score: number | null;
    score_breakdown: Record<string, number> | null;
    team: number | null;
    season?: number;
    end_fate?: string | null;
    player: PlayerRow;
  }>;
  game_turns: GameTurnRow[];
  game_extensions: Array<{
    extension_id: string;
    scenario_id: string | null;
    extension: ExtensionRow & { extension_scenarios: ScenarioRow[] };
  }>;
  score_events: Array<{
    player_id: string;
    score: number;
    round: number;
    created_at: string;
  }>;
  dice_rolls: Array<{ value: number; created_at: string }>;
  game_stage_passes: Array<{ player_id: string; stage: number }>;
  game_stages: Array<{
    stage: number;
    goal_key: string;
    goal_params: Record<string, string> | null;
    turns: number;
  }>;
  game_stage_scores: Array<{
    stage: number;
    player_id: string;
    points: number;
    cleared: boolean;
    hedged: boolean;
  }>;
  game_milestones: Array<{
    player_id: string;
    milestone_key: string;
    stage: number | null;
    points?: number | null;
    created_at: string;
  }>;
  game_phases: Array<{
    stage: number;
    phase_key: string;
    duration_s: number;
    laps: number | null;
  }>;
};

/** One party with everything the play screen reads, from its nested select. */
export function toPopulatedGame(row: PopulatedRow): PopulatedGame {
  const players = [...row.game_players]
    .sort((a, b) => a.seat_order - b.seat_order)
    .map(gp => ({
      gameId: gp.game_id as GameId,
      playerId: gp.player_id as PlayerId,
      seatOrder: gp.seat_order,
      isWinner: gp.is_winner,
      score: gp.score,
      scoreBreakdown: gp.score_breakdown ?? null,
      team: gp.team,
      // `?? 1` guards a backend without the column yet.
      season: gp.season ?? 1,
      endFate: gp.end_fate ?? null,
      player: toPlayer(gp.player),
    })) satisfies Array<GamePlayer & { player: Player }>;

  const boardgame = toBoardgame(row.boardgame);
  const config = row.config ? toConfig(row.config) : null;
  const templateFields = (row.boardgame.config_templates?.fields ??
    []) as unknown as FieldSpec[];

  // Active extensions, with the scenario chosen for each. Their scoresheet
  // additions compose onto the base scoring.
  const extensions = row.game_extensions.map(ge => ({
    ...toExtension(ge.extension),
    scenarioId: ge.scenario_id as ExtensionScenarioId | null,
  }));
  const scoring = composeScoring(boardgame.scoring, extensions);
  boardgame.scoring = scoring;

  // The game's own snapshot (tweaked at the recap) wins over the source
  // config's values, which win over the template default.
  const effectiveValues =
    (row.config_values as ConfigValues | null) ?? config?.values ?? null;
  const winThreshold = resolveWinTarget(
    scoring?.stopCondition,
    templateFields,
    effectiveValues,
    extensions,
  );
  const turnSchedule = turnScheduleFrom(effectiveValues, templateFields);
  // How long this table gets to notice a stage change before the clock
  // starts without it — settled here, where the template defaults are
  // still in reach, like the schedule above.
  const stageHoldS = stageHoldSeconds(effectiveValues, templateFields);
  // The draft is a variant: only the game's own configuration knows whether
  // this table is playing it, and only here are the template's defaults
  // still in reach.
  const drafting = draftingOn(
    boardgame.phases,
    effectiveValues,
    templateFields,
  );
  // Phase 10's variant: the same kind of switch, read the same way.
  const ladderFixed = ladderFixedOn(
    boardgame.stages,
    effectiveValues,
    templateFields,
  );

  const scoreEvents = [...row.score_events]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map(e => ({
      playerId: e.player_id as PlayerId,
      score: e.score,
      round: e.round,
      at: e.created_at,
    }));

  const diceRolls = [...row.dice_rolls]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map(d => ({ value: d.value, at: d.created_at }));

  const stagePasses = [...row.game_stage_passes]
    .sort((a, b) => a.stage - b.stage)
    .map(p => ({ playerId: p.player_id as PlayerId, stage: p.stage }));

  // The calendar, in play order — the whole game reads it by index.
  const stages = [...row.game_stages]
    .sort((a, b) => a.stage - b.stage)
    .map(s => ({
      stage: s.stage,
      goalKey: s.goal_key,
      // `?? {}` fallback; the column has a default.
      goalParams: s.goal_params ?? {},
      turns: s.turns,
    }));

  const stageScores = row.game_stage_scores.map(s => ({
    stage: s.stage,
    playerId: s.player_id as PlayerId,
    points: s.points,
    cleared: s.cleared,
    hedged: s.hedged,
  }));

  // Oldest generation first, so the recap reads them the way they were
  // played instead of the way Postgres happened to return them.
  const phaseTimes = [...row.game_phases]
    .sort((a, b) => a.stage - b.stage)
    .map(p => ({
      stage: p.stage,
      phaseKey: p.phase_key,
      durationS: p.duration_s,
      laps: p.laps,
    }));

  // Oldest first: the order they were taken in is the order they are read
  // in, and it is what the stats will date each claim by.
  const milestoneClaims = [...row.game_milestones]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map(m => ({
      playerId: m.player_id as PlayerId,
      milestoneKey: m.milestone_key,
      stage: m.stage,
      // Only there when the table set it: absent, the catalogue's points stand.
      ...(typeof m.points === "number" ? { points: m.points } : {}),
    }));

  // In play order. Postgres hands nested rows back in whatever order they
  // lie on disk, and a slot freed by an old delete is reused by a later
  // turn — so the log came back shuffled now and then.
  const turns = [...row.game_turns]
    .sort((a, b) => a.turn_no - b.turn_no)
    .map(toGameTurn);

  return {
    ...toGame(row),
    boardgame,
    config,
    winThreshold,
    turnSchedule,
    drafting,
    ladderFixed,
    stageHoldS,
    extensions,
    scoreEvents,
    diceRolls,
    milestoneClaims,
    // `?? []`: null until something is drawn, absent on an older backend.
    milestoneDraw: (row.milestone_draw as string[] | null) ?? [],
    players,
    // `?? null` fallback for a current player not found among the seats.
    currentPlayer:
      players.find(p => p.playerId === row.current_player_id)?.player ?? null,
    turns,
    stagePasses,
    stages,
    stageScores,
    phaseTimes,
  };
}

/** Shared by the games list and by one sitting's parties — same shape either way. */
export const LIST_SELECT =
  "*, game_players(seat_order, is_winner, score, team, player:players(id, name))" +
  ", game_extensions(extension:extensions(name, sort_order)" +
  ", scenario:extension_scenarios(name))";

/** One row per ended game, with just what the stats read. */
export const STATS_SELECT =
  "id, boardgame_id, ended_at, round, mode, config_values, " +
  "boardgame:boardgames(name, kind, dice, end_camps, scoring, stages, config_templates(fields)), " +
  "config:configs(values), " +
  "game_extensions(scenario_id, " +
  "extension:extensions(*, extension_scenarios(*))), " +
  "game_players(player_id, seat_order, is_winner, score, score_breakdown, team, player:players(name)), " +
  "game_turns(player_id, round, duration_s, pause_duration_s, overtime_s), " +
  "dice_rolls(value, created_at), " +
  "game_stages(stage, goal_key, goal_params), " +
  "game_stage_scores(stage, player_id, points, cleared, hedged), " +
  "game_phases(stage, phase_key, duration_s, laps)";

/** What `getPopulated` selects: a party with everything its screens read. */
export const POPULATED_SELECT =
  "*, boardgame:boardgames(*, config_templates(fields)), config:configs(*), " +
  "game_players(*, player:players(*)), game_turns(*), " +
  "game_extensions(extension_id, scenario_id, " +
  "extension:extensions(*, extension_scenarios(*))), " +
  "score_events(player_id, score, round, created_at), " +
  "dice_rolls(value, created_at), " +
  "game_stage_passes(player_id, stage), " +
  "game_stages(stage, goal_key, goal_params, turns), " +
  "game_stage_scores(stage, player_id, points, cleared, hedged), " +
  "game_milestones(*), " +
  "game_phases(stage, phase_key, duration_s, laps)";
