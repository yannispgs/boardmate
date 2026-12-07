import { oauthErrorFor, parseTokenRequest } from "@/lib/mcp/oauth-params";
import { userClient } from "@/lib/mcp/user-client";

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };

function answer(body: object, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

/** The form of the request, or `null` if it is not a form (RFC 6749 §3.2). */
async function readForm(request: Request): Promise<URLSearchParams | null> {
  const type = request.headers.get("Content-Type") ?? "";
  if (!type.startsWith("application/x-www-form-urlencoded")) {
    return null;
  }

  return new URLSearchParams(await request.text());
}

/**
 * The token endpoint: a code traded once with its PKCE verifier, or a refresh
 * token rotated. A refresh token that comes back after its rotation revokes
 * its whole family and yields no row, without an error — the revocation must
 * not roll back — so an empty answer is `invalid_grant` too.
 */
export async function POST(request: Request): Promise<Response> {
  const form = await readForm(request);
  if (!form) {
    return answer({ error: "invalid_request" }, 400);
  }

  const parsed = parseTokenRequest(form);
  if ("error" in parsed) {
    return answer(parsed, 400);
  }

  const supabase = userClient();
  const { data, error } =
    parsed.grant === "authorization_code"
      ? await supabase.rpc("mcp_exchange_code", {
          p_code: parsed.code,
          p_verifier: parsed.verifier,
          p_client_id: parsed.clientId,
          p_redirect_uri: parsed.redirectUri,
        })
      : await supabase.rpc("mcp_refresh", {
          p_refresh_token: parsed.refreshToken,
          p_client_id: parsed.clientId,
        });

  const tokens = data?.[0];
  if (error || !tokens) {
    const { error: code, status } = oauthErrorFor(
      error ?? { message: "invalid_grant" },
    );

    return answer({ error: code }, status);
  }

  return answer({
    access_token: tokens.access_token,
    token_type: "Bearer",
    expires_in: tokens.expires_in,
    refresh_token: tokens.refresh_token,
  });
}
