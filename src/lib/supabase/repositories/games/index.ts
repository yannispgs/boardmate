import type { SupabaseClient } from "@supabase/supabase-js";
import { deviceId } from "@/lib/device-id";
import type { GameRepository } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import { gameLifecycle } from "./lifecycle";
import { gameScoringLock } from "./lock";
import { gameQueries } from "./queries";
import { gameScores } from "./scores";
import { gameTurns } from "./turns";
import { gameWatchers } from "./watch";

/**
 * Supabase-backed `GameRepository`. The only place the Supabase SDK touches
 * games / participations / turn logs. Turn rotation itself is pure domain
 * logic (`@/lib/game/turn`); this adapter only persists its results.
 *
 * Put together from one module per concern, each owning its share of the
 * interface: the reads, a party's lifecycle, its turns, its scores, the
 * scoring lock, and the Realtime watchers. Rows are mapped in `./mapping`.
 */
export function createGameRepository(
  supabase: SupabaseClient<Database>,
  device: string = deviceId(),
): GameRepository {
  return {
    ...gameQueries(supabase),
    ...gameLifecycle(supabase, device),
    ...gameTurns(supabase),
    ...gameScores(supabase),
    ...gameScoringLock(supabase, device),
    ...gameWatchers(supabase),
  };
}
