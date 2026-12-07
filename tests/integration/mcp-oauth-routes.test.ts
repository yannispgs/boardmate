import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GET as metadata } from "@/app/.well-known/oauth-authorization-server/route";
import { POST as register } from "@/app/api/oauth/register/route";
import { POST as token } from "@/app/api/oauth/token/route";

import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { localSupabaseEnv } from "./env";

// Boardmate's own OAuth endpoints, called the way Claude calls them: the
// metadata, open registration, then the token endpoint — on the real base.

const ORIGIN = "http://localhost:3000";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

let admin: TestUser;
let clientId: string;
const clientIds: string[] = [];

function registerRequest(body: unknown): Request {
  return new Request(`${ORIGIN}/api/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function tokenRequest(fields: Record<string, string>): Request {
  return new Request(`${ORIGIN}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}

/** A fresh code for `clientId`, approved by `admin`, with its verifier. */
async function approvedCode(): Promise<{ code: string; verifier: string }> {
  const verifier = randomBytes(32).toString("base64url");
  const { data, error } = await authedClient(admin.accessToken).rpc(
    "mcp_issue_code",
    {
      p_client_id: clientId,
      p_redirect_uri: CALLBACK,
      p_code_challenge: createHash("sha256")
        .update(verifier)
        .digest("base64url"),
    },
  );
  if (error || !data) {
    throw error ?? new Error("no code");
  }

  return { code: data, verifier };
}

async function trade(): Promise<Response> {
  const { code, verifier } = await approvedCode();

  return token(
    tokenRequest({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: clientId,
      redirect_uri: CALLBACK,
    }),
  );
}

function refresh(refreshToken: string): Promise<Response> {
  return token(
    tokenRequest({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
    }),
  );
}

beforeAll(async () => {
  // The routes build their client from the app's public env, as on Vercel —
  // here pointed at the local stack.
  const { url, anonKey } = localSupabaseEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey;

  admin = await createTestUser();

  const response = await register(
    registerRequest({ client_name: "Claude", redirect_uris: [CALLBACK] }),
  );
  const body = (await response.json()) as { client_id: string };
  clientId = body.client_id;
  clientIds.push(clientId);
});

afterAll(async () => {
  if (admin) {
    await deleteTestUser(admin.id);
  }
  if (clientIds.length > 0) {
    await serviceClient().from("mcp_clients").delete().in("id", clientIds);
  }
});

describe("MCP — OAuth routes", () => {
  it("serves the authorization server metadata", async () => {
    const response = metadata(
      new Request(`${ORIGIN}/.well-known/oauth-authorization-server`),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");

    const body = (await response.json()) as Record<string, unknown>;

    expect(body.issuer).toBe(ORIGIN);
    expect(body.token_endpoint).toBe(`${ORIGIN}/api/oauth/token`);
  });

  it("registers a client", async () => {
    const response = await register(
      registerRequest({
        client_name: "Claude Code",
        redirect_uris: ["http://localhost:8765/callback"],
      }),
    );

    expect(response.status).toBe(201);

    const body = (await response.json()) as Record<string, unknown>;
    clientIds.push(body.client_id as string);

    expect(body).toEqual({
      client_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      client_name: "Claude Code",
      redirect_uris: ["http://localhost:8765/callback"],
      token_endpoint_auth_method: "none",
    });
  });

  it.each([
    { client_name: "Claude", redirect_uris: ["http://evil.com/cb"] },
    { client_name: "", redirect_uris: [CALLBACK] },
    { client_name: "Claude" },
  ])("refuses bad client metadata %j", async body => {
    const response = await register(registerRequest(body));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_client_metadata" });
  });

  it("refuses a registration body that is not JSON", async () => {
    const response = await register(
      new Request(`${ORIGIN}/api/oauth/register`, {
        method: "POST",
        body: "client_name=Claude",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_client_metadata" });
  });

  it("trades a code for a token pair", async () => {
    const response = await trade();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      access_token: expect.stringMatching(/^bm_at_/),
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: expect.stringMatching(/^bm_rt_/),
    });
  });

  it("refuses a wrong code", async () => {
    const { verifier } = await approvedCode();
    const response = await token(
      tokenRequest({
        grant_type: "authorization_code",
        code: "bm_code_wrong",
        code_verifier: verifier,
        client_id: clientId,
        redirect_uri: CALLBACK,
      }),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "invalid_grant" });
  });

  it("refuses a JSON body", async () => {
    const { code, verifier } = await approvedCode();
    const response = await token(
      new Request(`${ORIGIN}/api/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code,
          code_verifier: verifier,
          client_id: clientId,
          redirect_uri: CALLBACK,
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request" });
  });

  it("refuses an unsupported grant", async () => {
    const response = await token(
      tokenRequest({ grant_type: "password", client_id: clientId }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "unsupported_grant_type" });
  });

  it("rotates a refresh token, and a replay revokes the family", async () => {
    const first = (await (await trade()).json()) as { refresh_token: string };

    const rotated = await refresh(first.refresh_token);

    expect(rotated.status).toBe(200);

    const second = (await rotated.json()) as {
      access_token: string;
      refresh_token: string;
    };

    expect(second.refresh_token).not.toBe(first.refresh_token);

    const replay = await refresh(first.refresh_token);

    expect(replay.status).toBe(400);
    expect(await replay.json()).toEqual({ error: "invalid_grant" });

    const afterReplay = await refresh(second.refresh_token);

    expect(afterReplay.status).toBe(400);
    expect(await afterReplay.json()).toEqual({ error: "invalid_grant" });
  });
});
