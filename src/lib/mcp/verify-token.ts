import type { AuthInfo } from "@modelcontextprotocol/server";

import { mayUseConnector } from "@/lib/mcp/access";
import { userClient } from "@/lib/mcp/user-client";

/**
 * The token check `/api/mcp` runs before any tool: a Supabase access token
 * whose signature and expiry hold, for an account that holds `mcp.use`.
 * Anything else is `undefined`, which the route answers with a 401 and the
 * pointer to where the client may sign in.
 */
export async function verifyToken(
  _req: Request,
  bearerToken?: string,
): Promise<AuthInfo | undefined> {
  if (!bearerToken) {
    return undefined;
  }

  const supabase = userClient(bearerToken);
  const { data, error } = await supabase.auth.getClaims(bearerToken);

  if (error || !data) {
    return undefined;
  }

  if (!(await mayUseConnector(supabase))) {
    return undefined;
  }

  const { claims } = data;

  return {
    token: bearerToken,
    // Set on tokens the OAuth server issued; a token from the app's own sign-in
    // has none, and reads as the account itself.
    clientId: typeof claims.client_id === "string" ? claims.client_id : "app",
    scopes: [],
    expiresAt: claims.exp,
    extra: { userId: claims.sub },
  };
}
