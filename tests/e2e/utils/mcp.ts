import { createHash, randomBytes } from "node:crypto";

import { type APIRequestContext, expect, type Page } from "@playwright/test";

/**
 * Claude's side of the connector, against Boardmate's own OAuth server:
 * register a client, send the account to `/oauth/authorize`, trade the code
 * for a token. Shared by the connector journeys and « Mon compte ».
 */

export const ORIGIN = "http://127.0.0.1:3000";
export const REDIRECT_URI = `${ORIGIN}/e2e-mcp-callback`;

/** Registers a throwaway public client, the way Claude does (RFC 7591). */
export async function registerClient(
  request: APIRequestContext,
  name: string,
  redirectUri = REDIRECT_URI,
): Promise<string> {
  const response = await request.post("/api/oauth/register", {
    data: { client_name: name, redirect_uris: [redirectUri] },
  });
  expect(response.status(), await response.text()).toBe(201);

  return ((await response.json()) as { client_id: string }).client_id;
}

/** Clicks one of the consent buttons and returns where the client is sent. */
export async function decide(page: Page, button: "Autoriser" | "Refuser") {
  const callback = page.waitForRequest(req =>
    req.url().startsWith(REDIRECT_URI),
  );
  await page.getByRole("button", { name: button }).click();

  return new URL((await callback).url());
}

/** The authorize path a client opens, with its PKCE pair (S256). */
export function authorizeUrl(clientId: string, redirectUri = REDIRECT_URI) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "e2e-state",
  });

  return { href: `/oauth/authorize?${query}`, verifier, challenge };
}

/** Trades the code for an access token at Boardmate's token endpoint. */
export async function exchange(
  request: APIRequestContext,
  clientId: string,
  code: string,
  verifier: string,
): Promise<string> {
  const response = await request.post("/api/oauth/token", {
    form: {
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
    },
  });
  expect(response.ok(), await response.text()).toBe(true);

  return ((await response.json()) as { access_token: string }).access_token;
}
