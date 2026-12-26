import type { SupabaseClient } from "@supabase/supabase-js";
import type { GameId } from "@/lib/domain";
import { requirePublicEnv } from "@/lib/env";
import { AlreadyEndedError } from "@/lib/repositories/errors";
import type { GameRepository, ScoringLock } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";
import { createFreshReadings } from "@/lib/supabase/repositories/fresh-readings";
import { watchRow } from "@/lib/supabase/repositories/watch-table";

/**
 * Who holds the score form: one phone at a time counts the points, another may
 * take over, and every screen open on the party follows who has it.
 */
export function gameScoringLock(
  supabase: SupabaseClient<Database>,
  device: string,
): Pick<
  GameRepository,
  | "claimScoring"
  | "releaseScoring"
  | "releaseScoringOnExit"
  | "watchScoringLock"
> {
  const games = () => supabase.from("games");
  /** The session's token, for the release sent as the page goes away. */
  let exitToken: string | null = null;
  /**
   * The screens following who holds a score form, by party, told each time
   * this phone's own claim or release on it lands (see
   * {@link watchScoringLock}). A party's set stays once emptied: one per party
   * opened on this phone, which is a handful.
   */
  const lockWatchers = new Map<GameId, Set<() => void>>();

  /** This phone's own claim or release on `id` has landed. */
  function lockWritten(id: GameId) {
    for (const told of lockWatchers.get(id) ?? []) {
      told();
    }
  }

  /** Who holds the score form, read off the `games` row, from this phone's side. */
  function lockOf(row: {
    scoring_lock: string | null;
    scoring_locked_at: string | null;
  }): ScoringLock {
    // The hold and its time are set and cleared together.
    if (row.scoring_lock === null || row.scoring_locked_at === null) {
      return { holder: null, lockedAt: null };
    }

    return {
      holder: row.scoring_lock === device ? "me" : "other",
      lockedAt: new Date(row.scoring_locked_at),
    };
  }

  return {
    async claimScoring(id, options) {
      // Kept for the request sent as the page goes away, which cannot wait on
      // the session to be read.
      const { data: session } = await supabase.auth.getSession();
      exitToken = session.session?.access_token ?? null;

      const { data, error } = await supabase.rpc("claim_scoring", {
        p_game: id,
        p_device: device,
        p_take_over: options?.takeOver ?? false,
      });
      /* c8 ignore next 3 -- defensive guard: a healthy rpc doesn't error */
      if (error) {
        throw new Error(`Comptage des points: ${error.message}`);
      }

      lockWritten(id);

      const row = data.at(0);

      if (row === undefined || row.status === "ended") {
        throw new AlreadyEndedError();
      }

      return lockOf({
        scoring_lock: row.holder,
        scoring_locked_at: row.locked_at,
      });
    },

    async releaseScoring(id) {
      const { error } = await supabase.rpc("release_scoring", {
        p_game: id,
        p_device: device,
      });
      /* c8 ignore next 3 -- defensive guard: a healthy rpc doesn't error */
      if (error) {
        throw new Error(`Comptage des points: ${error.message}`);
      }

      lockWritten(id);
    },

    /* c8 ignore start -- fires as the page unloads, exercised manually */
    releaseScoringOnExit(id) {
      if (exitToken === null) {
        return;
      }

      const { supabaseUrl, supabaseAnonKey } = requirePublicEnv();

      void fetch(`${supabaseUrl}/rest/v1/rpc/release_scoring`, {
        method: "POST",
        keepalive: true,
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${exitToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_game: id, p_device: device }),
      });
    },
    /* c8 ignore stop */

    watchScoringLock(id, onChange) {
      // Who holds the form is always read off the row, never taken from a
      // change: a change may land long after the row moved again — the stop
      // that came just before this phone's claim arrives after the claim's
      // answer, and would hand the form back to nobody.
      //
      // So is a reading: one that set out before this phone's own claim or
      // release landed may predate it, and one older than a reading already
      // shown is behind it. Both are dropped; a fresh one goes out as this
      // phone's own write lands.
      let live = true;
      const readings = createFreshReadings();

      const read = () => {
        const fresh = readings.ask();

        void games()
          .select("scoring_lock, scoring_locked_at")
          .eq("id", id)
          .single()
          .then(({ data }) => {
            if (!live || !data || !fresh()) {
              return;
            }

            onChange(lockOf(data));
          });
      };

      const written = () => {
        readings.wrote();
        read();
      };
      const watchers = lockWatchers.get(id) ?? new Set<() => void>();

      // Who holds it now, for a phone opening the party mid-count — then on
      // every change from there on, and each time the channel (re)joins.
      lockWatchers.set(id, watchers);
      watchers.add(written);
      read();

      /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
      const stop = watchRow(supabase, "games", id, read, read);
      /* c8 ignore stop */

      return () => {
        live = false;
        watchers.delete(written);
        stop();
      };
    },
  };
}
