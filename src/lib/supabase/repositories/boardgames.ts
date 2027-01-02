import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  Boardgame,
  BoardgameId,
  BoardgameKind,
  BoardgameUpdate,
  NewBoardgame,
  RoundGoal,
  ScoringSpec,
  TeamFormat,
  TurnMode,
} from "@/lib/domain";
import { toBoardGenerator } from "@/lib/domain";
import { parseRoundLimitByPlayers } from "@/lib/game/round-limit";
import {
  BoardgameInUseError,
  DuplicateNameError,
  MilestoneInUseError,
} from "@/lib/repositories/errors";
import type {
  BoardgameRepository,
  Unsubscribe,
} from "@/lib/repositories/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import {
  FK_VIOLATION,
  UNIQUE_VIOLATION,
} from "@/lib/supabase/repositories/pg-error-codes";
import { watchTable } from "@/lib/supabase/repositories/watch-table";

type BoardgameRow = Database["public"]["Tables"]["boardgames"]["Row"];
type BoardgameWrite = Database["public"]["Tables"]["boardgames"]["Update"];

const LOGO_BUCKET = "logos";

/** Maps a raw DB row to the domain `Boardgame` (snake_case -> camelCase). */
export function toBoardgame(row: BoardgameRow): Boardgame {
  return {
    id: row.id as BoardgameId,
    name: row.name,
    logoUrl: row.logo_url,
    minPlayers: row.min_players,
    maxPlayers: row.max_players,
    recMinPlayers: row.rec_min_players,
    recMaxPlayers: row.rec_max_players,
    kind: row.kind as BoardgameKind,
    turnMode: row.turn_mode as TurnMode,
    // Reference data like `stages`: it decides whether the play screen has a
    // clock at all, so the editor never writes it back.
    timed: row.is_timed,
    // A preference, unlike `timed`: it changes nothing about how the game is
    // played or recorded, only whether the finished party offers to deal the
    // next one — so the editor does write it back.
    chainable: row.is_chainable,
    avgDurationMin: row.avg_duration_min,
    tags: row.tags,
    // Authored per boardgame as data; null when the game isn't scored.
    scoring: (row.scoring as ScoringSpec | null) ?? null,
    roundLimit: row.round_limit,
    roundLimitByPlayers: parseRoundLimitByPlayers(row.round_limit_by_players),
    dice: (row.dice as Boardgame["dice"]) ?? null,
    // Reference data, authored in migrations — never written back from the app.
    roundGoals: row.round_goals as unknown as RoundGoal[],
    // The rulebook's too, but for its name and a fixed count: the editor writes
    // those two back, over the spec as it stands.
    stages: (row.stages as Boardgame["stages"]) ?? null,
    phases: (row.phases as Boardgame["phases"]) ?? null,
    milestones: (row.milestones as Boardgame["milestones"]) ?? null,
    endCamps: (row.end_camps as Boardgame["endCamps"]) ?? null,
    trackSeatStats: row.track_seat_stats,
    turnCountVaries: row.turn_count_varies,
    boardGenerator: toBoardGenerator(row.board_generator),
    teamFormats: (row.team_formats as unknown as TeamFormat[] | null) ?? null,
    isActive: row.is_active,
    // Denormalized column kept up to date by a DB trigger on games.
    hasGames: row.has_games,
    createdAt: row.created_at,
  };
}

/**
 * Maps a domain input to a partial DB write payload (camelCase -> snake_case).
 * Only keys actually present are emitted, so an update never overwrites a
 * column that wasn't in the patch.
 */
function toRow(input: NewBoardgame | BoardgameUpdate): BoardgameWrite {
  return withoutAbsent({
    name: input.name,
    logo_url: input.logoUrl,
    min_players: input.minPlayers,
    max_players: input.maxPlayers,
    rec_min_players: input.recMinPlayers,
    rec_max_players: input.recMaxPlayers,
    kind: input.kind,
    turn_mode: input.turnMode,
    is_timed: input.timed,
    is_chainable: input.chainable,
    avg_duration_min: input.avgDurationMin,
    tags: input.tags,
    scoring: input.scoring as unknown as Json,
    round_limit: input.roundLimit,
    round_limit_by_players: input.roundLimitByPlayers as Json | undefined,
    dice: input.dice as unknown as Json,
    track_seat_stats: input.trackSeatStats,
    turn_count_varies: input.turnCountVaries,
    board_generator: input.boardGenerator,
    team_formats: input.teamFormats as unknown as Json,
    phases: input.phases as unknown as Json,
    stages: input.stages as unknown as Json,
  });
}

/**
 * Drops the columns the caller said nothing about. `undefined` means "absent",
 * never "clear it" — a column is emptied by passing `null` explicitly.
 */
function withoutAbsent(row: BoardgameWrite): BoardgameWrite {
  return Object.fromEntries(
    Object.entries(row).filter(([, value]) => value !== undefined),
  );
}

/**
 * Supabase-backed `BoardgameRepository`. The only place the Supabase SDK touches
 * boardgames — swapping the backend means rewriting just this file.
 */
export function createBoardgameRepository(
  supabase: SupabaseClient<Database>,
): BoardgameRepository {
  const boardgames = () => supabase.from("boardgames");

  return {
    async list() {
      const { data, error } = await boardgames()
        .select("*")
        .order("name", { ascending: true });
      /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
      if (error) {
        throw new Error(`Lecture des jeux: ${error.message}`);
      }
      return data.map(toBoardgame);
    },

    async get(id: BoardgameId) {
      const { data, error } = await boardgames()
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) {
        throw new Error(`Lecture du jeu: ${error.message}`);
      }
      return data ? toBoardgame(data) : null;
    },

    async create(input: NewBoardgame) {
      // name is required on NewBoardgame; spread the rest of the mapped fields.
      const { data, error } = await boardgames()
        .insert({ ...toRow(input), name: input.name })
        .select("*")
        .single();
      if (error) {
        throw new Error(`Création du jeu: ${error.message}`);
      }
      return toBoardgame(data);
    },

    async update(id: BoardgameId, patch: BoardgameUpdate) {
      const { data, error } = await boardgames()
        .update(toRow(patch))
        .eq("id", id)
        .select("*")
        .single();
      if (error) {
        throw new Error(`Mise à jour du jeu: ${error.message}`);
      }
      return toBoardgame(data);
    },

    async setActive(id: BoardgameId, isActive: boolean) {
      const { data, error } = await boardgames()
        .update({ is_active: isActive })
        .eq("id", id)
        .select("*")
        .single();
      if (error) {
        throw new Error(`Activation du jeu: ${error.message}`);
      }
      return toBoardgame(data);
    },

    async remove(id: BoardgameId) {
      // games.boardgame_id is on-delete-restrict, so Postgres rejects the delete
      // (23503) once the boardgame has games — surfaced as a typed
      // BoardgameInUseError. No prior count needed; the check is atomic.
      const { error } = await boardgames().delete().eq("id", id);
      if (error) {
        if (error.code === FK_VIOLATION) {
          throw new BoardgameInUseError();
        }
        throw new Error(`Suppression du jeu: ${error.message}`);
      }
    },

    async addDrawnMilestone(
      id: BoardgameId,
      entry: { key: string; label: string; hint: string; points: number },
    ) {
      // Appended by the database: sending the whole catalogue back would drop
      // what another phone added since it was read.
      const { error } = await supabase.rpc("add_drawn_milestone", {
        p_boardgame: id,
        p_key: entry.key,
        p_label: entry.label,
        p_hint: entry.hint,
        p_points: entry.points,
      });

      if (error?.code === UNIQUE_VIOLATION) {
        throw new DuplicateNameError();
      }

      if (error) {
        throw new Error(`Ajout au catalogue: ${error.message}`);
      }
    },

    async editDrawnMilestone(
      id: BoardgameId,
      entry: { key: string; label: string; hint: string; points: number },
    ) {
      const { error } = await supabase.rpc("edit_drawn_milestone", {
        p_boardgame: id,
        p_key: entry.key,
        p_label: entry.label,
        p_hint: entry.hint,
        p_points: entry.points,
      });

      if (error?.code === UNIQUE_VIOLATION) {
        throw new DuplicateNameError();
      }

      if (error) {
        throw new Error(`Correction du catalogue: ${error.message}`);
      }
    },

    async removeDrawnMilestone(id: BoardgameId, key: string) {
      const { error } = await supabase.rpc("remove_drawn_milestone", {
        p_boardgame: id,
        p_key: key,
      });

      if (error?.code === FK_VIOLATION) {
        throw new MilestoneInUseError();
      }

      if (error) {
        throw new Error(`Retrait du catalogue: ${error.message}`);
      }
    },

    async uploadLogo(file: File) {
      /* c8 ignore next -- `|| "png"` fallback for an extensionless filename */
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const path = `${crypto.randomUUID()}.${ext}`;
      const bucket = supabase.storage.from(LOGO_BUCKET);
      const { error } = await bucket.upload(path, file, {
        /* c8 ignore next -- `|| undefined` fallback for a typeless file */
        contentType: file.type || undefined,
        upsert: false,
      });
      /* c8 ignore next 3 -- defensive guard: happy upload path is e2e-tested */
      if (error) {
        throw new Error(`Envoi du logo: ${error.message}`);
      }
      return bucket.getPublicUrl(path).data.publicUrl;
    },

    /* c8 ignore next 3 -- Realtime channel glue, exercised via e2e/manual */
    subscribe(onChange: () => void): Unsubscribe {
      return watchTable(supabase, "boardgames", onChange);
    },
  };
}
