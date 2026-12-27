import { gateClient, loginPassSecret } from "@/lib/auth/login-pass";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { oauthErrorFor, parseClientMetadata } from "@/lib/mcp/oauth-params";

/**
 * Open client registration (RFC 7591): Claude registers itself before asking
 * an account to approve it. Public clients only — no secret, PKCE instead.
 * The limits (name, redirect URIs, client count) are `mcp_register_client`'s;
 * how often one caller may register is `enforce_rate_limit`'s.
 */
export async function POST(request: Request): Promise<Response> {
  const limit = await enforceRateLimit("mcp-register");
  if (!limit.allowed) {
    return Response.json(
      { error: "temporarily_unavailable" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterS) } },
    );
  }

  const metadata = parseClientMetadata(await request.json().catch(() => null));
  if ("error" in metadata) {
    return Response.json(metadata, { status: 400 });
  }

  const { data: clientId, error } = await gateClient().rpc(
    "mcp_register_client_gated",
    {
      p_secret: loginPassSecret(),
      p_name: metadata.name,
      p_redirect_uris: metadata.redirectUris,
    },
  );
  if (error || !clientId) {
    const { error: code, status } = oauthErrorFor(
      error ?? { message: "server_error" },
    );

    return Response.json({ error: code }, { status });
  }

  return Response.json(
    {
      client_id: clientId,
      client_name: metadata.name,
      redirect_uris: metadata.redirectUris,
      token_endpoint_auth_method: "none",
    },
    { status: 201 },
  );
}
