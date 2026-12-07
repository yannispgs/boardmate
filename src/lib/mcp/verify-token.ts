import type { AuthInfo } from "@modelcontextprotocol/server";

import { mayUseConnector } from "@/lib/mcp/access";
import { signInternalToken } from "@/lib/mcp/internal-token";
import { userClient } from "@/lib/mcp/user-client";

/**
 * The token check `/api/mcp` runs before any tool: a Boardmate access token
 * (`bm_at_…`) still valid, for an account that holds `mcp.use`. Anything else
 * — a Supabase session of the app included — is `undefined`, which the route
 * answers with a 401 and the pointer to where the client may sign in.
 */
export async function verifyToken(
  _req: Request,
  bearerToken?: string,
): Promise<AuthInfo | undefined> {
  if (!bearerToken) {
    return undefined;
  }

  const { data: userId, error } = await userClient().rpc("mcp_resolve_token", {
    p_access_token: bearerToken,
  });

  if (error || !userId) {
    return undefined;
  }

  const internal = signInternalToken(userId);

  if (!(await mayUseConnector(userClient(internal)))) {
    return undefined;
  }

  const { exp } = JSON.parse(
    Buffer.from(internal.split(".")[1], "base64url").toString(),
  ) as { exp: number };

  return {
    // The internal token, not the Boardmate one: `reposFor` reads the database
    // as the account with it, and the database keeps it to reads (`mcp`).
    token: internal,
    clientId: "boardmate",
    scopes: [],
    expiresAt: exp,
    extra: { userId },
  };
}
