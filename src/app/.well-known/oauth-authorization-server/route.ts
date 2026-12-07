import { metadataCorsOptionsRequestHandler } from "mcp-handler";

import { authorizationServerMetadata } from "@/lib/mcp/oauth-params";

/**
 * Boardmate's OAuth server, described for the Claude connector (RFC 8414):
 * where it signs in, registers itself and trades its tokens. Public on purpose
 * — it names endpoints, nothing more.
 */
export function GET(request: Request): Response {
  return Response.json(
    authorizationServerMetadata(new URL(request.url).origin),
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
