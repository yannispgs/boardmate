/**
 * Boardmate's own OAuth server for the Claude connector: what it publishes
 * (RFC 8414), and how it reads what clients send it — registrations (RFC 7591)
 * and token requests (RFC 6749 §4.1.3, §6). The rules themselves live in the
 * database functions (`mcp_register_client`, `mcp_exchange_code`,
 * `mcp_refresh`); this only shapes and translates.
 */

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  };
}

export type TokenRequest =
  | {
      grant: "authorization_code";
      code: string;
      verifier: string;
      clientId: string;
      redirectUri: string;
    }
  | { grant: "refresh_token"; refreshToken: string; clientId: string }
  | { error: "invalid_request" | "unsupported_grant_type" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a client id looks like one — asked before the database is: it would
 * otherwise answer a cast error, not an OAuth one.
 */
export function isClientId(value: string): boolean {
  return UUID.test(value);
}

/** A token request read from its form, its client id checked by {@link isClientId}. */
export function parseTokenRequest(form: URLSearchParams): TokenRequest {
  const field = (name: string) => form.get(name) || null;
  const grantType = field("grant_type");
  const clientId = field("client_id");

  if (!grantType) {
    return { error: "invalid_request" };
  }
  if (grantType !== "authorization_code" && grantType !== "refresh_token") {
    return { error: "unsupported_grant_type" };
  }
  if (!clientId || !isClientId(clientId)) {
    return { error: "invalid_request" };
  }

  if (grantType === "refresh_token") {
    const refreshToken = field("refresh_token");

    return refreshToken
      ? { grant: "refresh_token", refreshToken, clientId }
      : { error: "invalid_request" };
  }

  const code = field("code");
  const verifier = field("code_verifier");
  const redirectUri = field("redirect_uri");

  return code && verifier && redirectUri
    ? { grant: "authorization_code", code, verifier, clientId, redirectUri }
    : { error: "invalid_request" };
}

/**
 * A registration's name and redirect URIs, if they have the right types —
 * their limits (length, count, scheme) are the database's to enforce.
 */
export function parseClientMetadata(
  body: unknown,
):
  | { name: string; redirectUris: string[] }
  | { error: "invalid_client_metadata" } {
  if (typeof body !== "object" || body === null) {
    return { error: "invalid_client_metadata" };
  }

  const { client_name: name, redirect_uris: redirectUris } = body as Record<
    string,
    unknown
  >;

  if (
    typeof name !== "string" ||
    !Array.isArray(redirectUris) ||
    !redirectUris.every(uri => typeof uri === "string")
  ) {
    return { error: "invalid_client_metadata" };
  }

  return { name, redirectUris };
}

const OAUTH_ERRORS = new Set([
  "invalid_grant",
  "invalid_client_metadata",
  "invalid_request",
  "access_denied",
]);

/**
 * The OAuth answer to a database error. The functions raise the OAuth code as
 * their message; anything else is never shown to the client, only logged — by
 * its Postgres code and message alone, never the request's parameters, codes
 * or tokens.
 */
export function oauthErrorFor(error: { code?: string; message: string }): {
  error: string;
  status: number;
} {
  if (OAUTH_ERRORS.has(error.message)) {
    return { error: error.message, status: 400 };
  }
  if (error.message === "too_many_clients") {
    return { error: "temporarily_unavailable", status: 503 };
  }

  console.error("mcp: server_error", {
    code: error.code,
    message: error.message,
  });

  return { error: "server_error", status: 500 };
}
