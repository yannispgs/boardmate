import type { SupabaseClient } from "@supabase/supabase-js";
import type { GameStatus } from "@/lib/domain";
import type { GameRepository, Unsubscribe } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import { watchRow, watchTable } from "@/lib/supabase/repositories/watch-table";

/**
 * Following parties from the other phones: one party being launched or
 * changing status, and the games table as a whole.
 */
export function gameWatchers(
  supabase: SupabaseClient<Database>,
): Pick<GameRepository, "watchLaunch" | "watchStatus" | "subscribe"> {
  const games = () => supabase.from("games");

  return {
    /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
    watchLaunch(id, onLaunched) {
      let live = true;
      const launched = (row: { play_started_at: unknown } | null) => {
        if (live && row && row.play_started_at !== null) {
          onLaunched();
        }
      };

      const stop = watchRow(
        supabase,
        "games",
        id,
        row => launched(row as { play_started_at: unknown }),
        // A launch made while the channel was still joining is never told:
        // the row is read again once it has.
        () => {
          void games()
            .select("play_started_at")
            .eq("id", id)
            .single()
            .then(({ data }) => launched(data));
        },
      );

      return () => {
        live = false;
        stop();
      };
    },
    /* c8 ignore stop */

    /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
    watchStatus(id, onChange) {
      // A change only says that the row moved: the status it carries may be
      // long gone by the time it lands — a turn played before a stop can
      // arrive after the party is over. What is called back is the status
      // read now; the one carried only if that read fails, which beats
      // following nothing. The row is read once the channel has joined too:
      // a stop made while it was joining is never told.
      let live = true;

      const read = (carried?: GameStatus) => {
        void games()
          .select("status")
          .eq("id", id)
          .single()
          .then(({ data }) => {
            const status = (data?.status as GameStatus | undefined) ?? carried;

            if (live && status !== undefined) {
              onChange(status);
            }
          });
      };

      const stop = watchRow(
        supabase,
        "games",
        id,
        row => read(row.status as GameStatus),
        () => read(),
      );

      return () => {
        live = false;
        stop();
      };
    },
    /* c8 ignore stop */

    /* c8 ignore next 3 -- Realtime channel glue, exercised via e2e/manual */
    subscribe(onChange: () => void): Unsubscribe {
      return watchTable(supabase, "games", onChange);
    },
  };
}
