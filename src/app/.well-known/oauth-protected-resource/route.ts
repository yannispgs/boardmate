import {
  metadataCorsOptionsRequestHandler,
  protectedResourceHandler,
} from "mcp-handler";

/**
 * Where a client turned away by `/api/mcp` learns who to sign in with:
 * Boardmate's own OAuth server, at this same origin (RFC 9728). Public on
 * purpose — it names a sign-in page, nothing more.
 */
export function GET(request: Request): Response {
  return protectedResourceHandler({
    authServerUrls: [new URL(request.url).origin],
  })(request);
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
