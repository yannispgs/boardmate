import { oauthErrorFor, parseClientMetadata } from "@/lib/mcp/oauth-params";
import { userClient } from "@/lib/mcp/user-client";

/**
 * Open client registration (RFC 7591): Claude registers itself before asking
 * an account to approve it. Public clients only — no secret, PKCE instead.
 * The limits (name, redirect URIs, client count) are `mcp_register_client`'s.
 */
export async function POST(request: Request): Promise<Response> {
  const metadata = parseClientMetadata(await request.json().catch(() => null));
  if ("error" in metadata) {
    return Response.json(metadata, { status: 400 });
  }

  const { data: clientId, error } = await userClient().rpc(
    "mcp_register_client",
    { p_name: metadata.name, p_redirect_uris: metadata.redirectUris },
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
