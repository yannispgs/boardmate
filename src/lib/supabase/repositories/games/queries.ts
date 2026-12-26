import type { SupabaseClient } from "@supabase/supabase-js";
import type { GameId, GameSessionId, GameStatus } from "@/lib/domain";
import type { GameRepository } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import {
  type GameListRow,
  LIST_SELECT,
  POPULATED_SELECT,
  type PopulatedRow,
  STATS_SELECT,
  type StatsRow,
  toGameListItem,
  toPopulatedGame,
  toStatsRecord,
} from "./mapping";

/** The reads: the games list, one sitting's parties, the stats, one party. */
export function gameQueries(
  supabase: SupabaseClient<Database>,
): Pick<
  GameRepository,
  "list" | "listBySession" | "listStats" | "getPopulated"
> {
  const games = () => supabase.from("games");

  return {
    async list(filter?: { status?: GameStatus }) {
      const status = filter?.status ?? "ongoing";
      const { data, error } = await games()
        .select(LIST_SELECT)
        // A party waiting for its points is still on the table, not over.
        .in("status", status === "ongoing" ? ["ongoing", "scoring"] : [status])
        .order("started_at", { ascending: false });
      /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
      if (error) {
        throw new Error(`Lecture des parties: ${error.message}`);
      }

      return (data as unknown as GameListRow[]).map(toGameListItem);
    },

    async listBySession(sessionId: GameSessionId) {
      // Oldest first, unlike the list: an evening is read in the order it was
      // played, so the party on the table is the last line and its number is
      // its position.
      const { data, error } = await games()
        .select(LIST_SELECT)
        .eq("session_id", sessionId)
        .order("started_at", { ascending: true });
      /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
      if (error) {
        throw new Error(`Lecture de la soirée: ${error.message}`);
      }

      return (data as unknown as GameListRow[]).map(toGameListItem);
    },

    async listStats() {
      const { data, error } = await games()
        .select(STATS_SELECT)
        .eq("status", "ended");
      /* c8 ignore next 3 -- defensive guard: a healthy select doesn't error */
      if (error) {
        throw new Error(`Lecture des statistiques: ${error.message}`);
      }

      return (data as unknown as StatsRow[]).map(toStatsRecord);
    },

    async getPopulated(id: GameId) {
      const { data, error } = await games()
        .select(POPULATED_SELECT)
        .eq("id", id)
        .maybeSingle();
      if (error) {
        throw new Error(`Lecture de la partie: ${error.message}`);
      }

      if (!data) {
        return null;
      }

      return toPopulatedGame(data as unknown as PopulatedRow);
    },
  };
}
