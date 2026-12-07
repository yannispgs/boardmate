import { createMcpHandler, withMcpAuth } from "mcp-handler";

import { registerTools, type ToolContext } from "@/lib/mcp/tools";
import { userClient } from "@/lib/mcp/user-client";
import { verifyToken } from "@/lib/mcp/verify-token";
import { createBoardgameRepository } from "@/lib/supabase/repositories/boardgames";
import { createGameRepository } from "@/lib/supabase/repositories/games";
import { createPlayerRepository } from "@/lib/supabase/repositories/players";

/**
 * The Claude connector: Boardmate read through MCP, from Claude or Claude
 * Code, as the account that authorised it (Boardmate's own OAuth server, see
 * `/oauth/authorize`). Read-only — every tool is a read — and gated on
 * `mcp.use`, checked at each request by {@link verifyToken}.
 */
function reposFor(ctx: ToolContext) {
  const token = ctx.http?.authInfo?.token;

  /* c8 ignore next 3 -- withMcpAuth refuses any request without a token */
  if (!token) {
    throw new Error("Connexion requise.");
  }

  const supabase = userClient(token);

  return {
    // No phone holds anything here: the device only names who holds a score
    // form, and the connector never takes one.
    games: createGameRepository(supabase, "mcp"),
    players: createPlayerRepository(supabase),
    boardgames: createBoardgameRepository(supabase),
  };
}

const handler = createMcpHandler(server => registerTools(server, reposFor), {
  serverInfo: { name: "boardmate", version: "1.0.0" },
});

const authHandler = withMcpAuth(handler, verifyToken, { required: true });

export { authHandler as GET, authHandler as POST };
