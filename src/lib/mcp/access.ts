import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

/** The permission that lets an account plug Claude into Boardmate. */
export const MCP_PERMISSION = "mcp.use";

/**
 * Whether the account behind `supabase` may use the Claude connector.
 *
 * Asked twice: on the consent page, so an account without the right is told so
 * instead of being handed a connector that will refuse it; and on every call
 * to `/api/mcp`, so a right taken away stops the connector at its next request
 * rather than when its token runs out. A failed check reads as « no ».
 */
export async function mayUseConnector(
  supabase: SupabaseClient<Database>,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("has_permission", {
    p_key: MCP_PERMISSION,
  });

  return !error && data === true;
}
