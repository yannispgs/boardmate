import { createHash, randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";

import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { localStack } from "./utils/local-env";
import { adminClient } from "./utils/supabase";

/**
 * The Claude connector, driven the way Claude drives it: the client registers
 * itself with the Supabase OAuth server, sends the account to the consent page,
 * trades the code for a token and calls `/api/mcp` with it.
 */

const REDIRECT_URI = "http://127.0.0.1:3000/e2e-mcp-callback";

function base64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

/** Registers a throwaway public client, as Claude does on first connection. */
async function registerClient(name: string): Promise<string> {
  const { url } = localStack();
  const response = await fetch(`${url}/auth/v1/oauth/clients/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  expect(response.ok, await response.clone().text()).toBe(true);

  return ((await response.json()) as { client_id: string }).client_id;
}

/** The authorize URL a client opens, with its PKCE pair. */
function authorizeUrl(clientId: string) {
  const { url } = localStack();
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "e2e-state",
  });

  return { href: `${url}/auth/v1/oauth/authorize?${query}`, verifier };
}

async function exchange(clientId: string, code: string, verifier: string) {
  const { url } = localStack();
  const response = await fetch(`${url}/auth/v1/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
    }),
  });
  expect(response.ok, await response.clone().text()).toBe(true);

  return ((await response.json()) as { access_token: string }).access_token;
}

/** One JSON-RPC call to the connector, as an MCP client sends it. */
async function rpc(
  request: import("@playwright/test").APIRequestContext,
  token: string | null,
  method: string,
  params: object = {},
) {
  return request.post("/api/mcp", {
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-06-18",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
}

/** The JSON-RPC result, whether it came back as JSON or as one SSE event. */
async function resultOf(
  response: import("@playwright/test").APIResponse,
): Promise<Record<string, unknown>> {
  const text = await response.text();
  const json = text.startsWith("{")
    ? text
    : (/^data: (.*)$/m.exec(text)?.[1] ?? "{}");

  return (JSON.parse(json) as { result: Record<string, unknown> }).result;
}

test.describe("Claude connector", () => {
  test("turns away a call without a token, and says where to sign in", {
    tag: "@critical",
  }, async ({ request }) => {
    const refused = await rpc(request, null, "tools/list");

    expect(refused.status()).toBe(401);
    expect(refused.headers()["www-authenticate"]).toContain(
      "/.well-known/oauth-protected-resource",
    );

    const metadata = await request.get("/.well-known/oauth-protected-resource");
    expect(metadata.ok()).toBe(true);
    expect((await metadata.json()).authorization_servers).toEqual([
      `${localStack().url}/auth/v1`,
    ]);
  });

  test("lets an allowed account authorise Claude, then reads as that account", {
    tag: "@critical",
  }, async ({ page, request }) => {
    const clientId = await registerClient("Claude E2E");
    const { href, verifier } = authorizeUrl(clientId);

    await page.goto(href);
    await expect(page).toHaveURL(/\/oauth\/consent\?authorization_id=/);
    await expect(
      page.getByText("Claude E2E demande à consulter Boardmate en ton nom"),
    ).toBeVisible();

    const callback = page.waitForRequest(req =>
      req.url().startsWith(REDIRECT_URI),
    );
    await page.getByRole("button", { name: "Autoriser" }).click();
    const redirected = new URL((await callback).url());

    expect(redirected.searchParams.get("state")).toBe("e2e-state");
    const token = await exchange(
      clientId,
      redirected.searchParams.get("code") ?? "",
      verifier,
    );

    const listed = await resultOf(await rpc(request, token, "tools/list"));
    expect(
      (listed.tools as Array<{ name: string }>).map(t => t.name).sort(),
    ).toEqual([
      "boardgame_stats",
      "get_game",
      "list_boardgames",
      "list_games",
      "list_players",
      "player_stats",
    ]);

    const called = await resultOf(
      await rpc(request, token, "tools/call", {
        name: "boardgame_stats",
        arguments: { boardgame: "catan" },
      }),
    );
    const [content] = called.content as Array<{ text: string }>;
    expect(called.isError).toBeFalsy();
    expect(JSON.parse(content.text).boardgame).toBe("Catan");
  });

  test("tells an account without the right that it has no access", async ({
    browser,
  }) => {
    const email = uniqueEmail("e2e-mcp-nobody");
    const { error } = await adminClient().auth.admin.createUser({
      email,
      email_confirm: true,
    });
    expect(error).toBeNull();

    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await loginViaOtp(page, email, { asAdmin: false });

    const clientId = await registerClient("Claude E2E refusé");
    await page.goto(authorizeUrl(clientId).href);

    await expect(page).toHaveURL(/\/oauth\/consent\?authorization_id=/);
    await expect(
      page.getByText("Ton compte n'a pas accès au connecteur Claude."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Autoriser" })).toHaveCount(
      0,
    );

    await context.close();
  });
});
