import { describe, expect, it, vi } from "vitest";

import {
  authorizationServerMetadata,
  oauthErrorFor,
  parseClientMetadata,
  parseTokenRequest,
} from "@/lib/mcp/oauth-params";

const CLIENT_ID = "6f1c2c0e-6a0b-4c3e-9d0e-2f4a1b3c5d7e";

describe("authorizationServerMetadata", () => {
  it("points every endpoint at the given origin", () => {
    const metadata = authorizationServerMetadata("https://boardmate.test");

    expect(metadata).toEqual({
      issuer: "https://boardmate.test",
      authorization_endpoint: "https://boardmate.test/oauth/authorize",
      token_endpoint: "https://boardmate.test/api/oauth/token",
      registration_endpoint: "https://boardmate.test/api/oauth/register",
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  });
});

describe("parseTokenRequest", () => {
  const form = (fields: Record<string, string>) => new URLSearchParams(fields);

  it("asks for a grant type", () => {
    expect(parseTokenRequest(form({ client_id: CLIENT_ID }))).toEqual({
      error: "invalid_request",
    });
  });

  it("refuses any grant but a code or a refresh token", () => {
    expect(
      parseTokenRequest(form({ grant_type: "password", client_id: CLIENT_ID })),
    ).toEqual({ error: "unsupported_grant_type" });
  });

  it("asks a code trade for its verifier", () => {
    expect(
      parseTokenRequest(
        form({
          grant_type: "authorization_code",
          code: "bm_code_x",
          client_id: CLIENT_ID,
          redirect_uri: "https://claude.ai/cb",
        }),
      ),
    ).toEqual({ error: "invalid_request" });
  });

  it("asks a refresh for its token", () => {
    expect(
      parseTokenRequest(
        form({ grant_type: "refresh_token", client_id: CLIENT_ID }),
      ),
    ).toEqual({ error: "invalid_request" });
  });

  it("asks for a client id shaped as one", () => {
    expect(
      parseTokenRequest(
        form({
          grant_type: "refresh_token",
          refresh_token: "bm_rt_x",
          client_id: "not-a-uuid",
        }),
      ),
    ).toEqual({ error: "invalid_request" });
  });

  it("reads a code trade", () => {
    expect(
      parseTokenRequest(
        form({
          grant_type: "authorization_code",
          code: "bm_code_x",
          code_verifier: "verifier",
          client_id: CLIENT_ID,
          redirect_uri: "https://claude.ai/cb",
        }),
      ),
    ).toEqual({
      grant: "authorization_code",
      code: "bm_code_x",
      verifier: "verifier",
      clientId: CLIENT_ID,
      redirectUri: "https://claude.ai/cb",
    });
  });

  it("reads a refresh", () => {
    expect(
      parseTokenRequest(
        form({
          grant_type: "refresh_token",
          refresh_token: "bm_rt_x",
          client_id: CLIENT_ID,
        }),
      ),
    ).toEqual({
      grant: "refresh_token",
      refreshToken: "bm_rt_x",
      clientId: CLIENT_ID,
    });
  });
});

describe("parseClientMetadata", () => {
  it("reads a name and redirect URIs", () => {
    expect(
      parseClientMetadata({
        client_name: "Claude",
        redirect_uris: ["https://claude.ai/cb"],
      }),
    ).toEqual({ name: "Claude", redirectUris: ["https://claude.ai/cb"] });
  });

  it.each([
    null,
    "text",
    {},
    { client_name: 3, redirect_uris: ["https://claude.ai/cb"] },
    { client_name: "Claude", redirect_uris: "https://claude.ai/cb" },
    { client_name: "Claude", redirect_uris: [3] },
  ])("refuses %j", body => {
    expect(parseClientMetadata(body)).toEqual({
      error: "invalid_client_metadata",
    });
  });
});

describe("oauthErrorFor", () => {
  it.each([
    ["invalid_grant", "invalid_grant", 400],
    ["invalid_client_metadata", "invalid_client_metadata", 400],
    ["invalid_request", "invalid_request", 400],
    ["access_denied", "access_denied", 400],
    ["too_many_clients", "temporarily_unavailable", 503],
    ['relation "x" does not exist', "server_error", 500],
  ])("maps %s to %s", (message, error, status) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(oauthErrorFor({ message })).toEqual({ error, status });
    expect(log).toHaveBeenCalledTimes(status === 500 ? 1 : 0);
    log.mockRestore();
  });

  it("logs a server error by its Postgres code and message only", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    oauthErrorFor({
      code: "42P01",
      message: 'relation "x" does not exist',
      details: "bm_code_secret",
      hint: "p_verifier",
    } as { code: string; message: string });

    expect(log).toHaveBeenCalledExactlyOnceWith("mcp: server_error", {
      code: "42P01",
      message: 'relation "x" does not exist',
    });
    log.mockRestore();
  });
});
