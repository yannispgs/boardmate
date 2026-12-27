import { createHash, randomBytes } from "node:crypto";

import { anonClient, authedClient } from "./client";

const REDIRECT_URI = "http://127.0.0.1:3000/integration-mcp-callback";

/**
 * A real Boardmate access token (`bm_at_…`) for `accessToken`'s account,
 * minted the way Claude gets one: the client registers itself, the account
 * approves (a code), the code is traded with its PKCE verifier. Returns the
 * tokens and the client to delete afterwards (`mcp_clients`).
 */
export async function connectorToken(
  accessToken: string,
): Promise<{ token: string; refreshToken: string; clientId: string }> {
  const { data: clientId, error: registerError } = await anonClient().rpc(
    "mcp_register_client_gated",
    {
      p_secret: "local-login-pass-secret",
      p_name: "Claude intégration",
      p_redirect_uris: [REDIRECT_URI],
    },
  );
  if (registerError || !clientId) {
    throw registerError ?? new Error("no client");
  }

  const verifier = randomBytes(32).toString("base64url");
  const { data: code, error: codeError } = await authedClient(accessToken).rpc(
    "mcp_issue_code",
    {
      p_client_id: clientId,
      p_redirect_uri: REDIRECT_URI,
      p_code_challenge: createHash("sha256")
        .update(verifier)
        .digest("base64url"),
    },
  );
  if (codeError || !code) {
    throw codeError ?? new Error("no code");
  }

  const { data, error } = await anonClient().rpc("mcp_exchange_code", {
    p_code: code,
    p_verifier: verifier,
    p_client_id: clientId,
    p_redirect_uri: REDIRECT_URI,
  });
  if (error || !data?.[0]) {
    throw error ?? new Error("no tokens");
  }

  return {
    token: data[0].access_token,
    refreshToken: data[0].refresh_token,
    clientId,
  };
}
