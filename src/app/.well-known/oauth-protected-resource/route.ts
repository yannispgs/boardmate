import {
  metadataCorsOptionsRequestHandler,
  protectedResourceHandler,
} from "mcp-handler";

import { requirePublicEnv } from "@/lib/env";

/**
 * Where a client turned away by `/api/mcp` learns who to sign in with: the
 * OAuth server of this project's Supabase Auth (RFC 9728). Public on purpose —
 * it names a sign-in page, nothing more.
 */
export function GET(request: Request): Response {
  const { supabaseUrl } = requirePublicEnv();

  return protectedResourceHandler({
    authServerUrls: [`${supabaseUrl}/auth/v1`],
  })(request);
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
