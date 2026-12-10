import type { SupabaseClient } from "@supabase/supabase-js";

import type { Unsubscribe } from "@/lib/repositories/types";
import type { Database } from "@/lib/supabase/database.types";

type TableName = keyof Database["public"]["Tables"];

/**
 * How many channels have been opened so far, so each one gets a topic of its
 * own. Realtime refuses a second `postgres_changes` listener on an already
 * joined channel, and the SDK hands back the *same* channel for the same topic
 * — so two screens watching the same table would throw. A screen showing a
 * finished game does exactly that: it follows the game and reads the record
 * books, both off `games`.
 */
let opened = 0;

/**
 * Follows every change on a table and calls back on each one, until the
 * returned function is called. One channel per caller, never shared.
 */
/* c8 ignore start -- Realtime channel glue, exercised via e2e/manual */
export function watchTable(
  supabase: SupabaseClient<Database>,
  table: TableName,
  onChange: () => void,
): Unsubscribe {
  opened += 1;
  const channel = supabase
    .channel(`public:${table}#${opened}`)
    .on("postgres_changes", { event: "*", schema: "public", table }, () => {
      onChange();
    })
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
/* c8 ignore stop */

/**
 * Follows one row of a table and hands over each new version of it, until the
 * returned function is called. For a screen that has to hear one field change
 * on another phone without reloading everything it shows.
 *
 * A change is only heard once the channel has joined, which takes a moment
 * after the screen has read the row — longer on a slow phone, and again each
 * time the connection comes back. A change landing in between is never told:
 * `onJoined` is called each time the channel (re)joins, for the caller to read
 * the row again and catch up.
 */
/* c8 ignore start -- Realtime channel glue, exercised via e2e/manual */
export function watchRow(
  supabase: SupabaseClient<Database>,
  table: TableName,
  id: string,
  onChange: (row: Record<string, unknown>) => void,
  onJoined?: () => void,
): Unsubscribe {
  opened += 1;
  const channel = supabase
    .channel(`public:${table}:${id}#${opened}`)
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table, filter: `id=eq.${id}` },
      payload => {
        onChange(payload.new);
      },
    )
    .subscribe(status => {
      if (status === "SUBSCRIBED") {
        onJoined?.();
      }
    });

  return () => {
    supabase.removeChannel(channel);
  };
}
/* c8 ignore stop */
