import { createHash, randomBytes } from "node:crypto";

import {
  type APIRequestContext,
  type APIResponse,
  type Browser,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { waitForLoginCode } from "./utils/mailpit";
import { adminClient, createAdminAccount } from "./utils/supabase";

/**
 * The Claude connector, driven the way Claude drives it, against Boardmate's
 * own OAuth server: it registers itself, sends the account to
 * `/oauth/authorize`, trades the code for a token and calls `/api/mcp` with it.
 */

const ORIGIN = "http://127.0.0.1:3000";
const REDIRECT_URI = `${ORIGIN}/e2e-mcp-callback`;

/** What each test minted, dropped once it is over. */
const clients: string[] = [];
const accounts: string[] = [];
const roles: string[] = [];

test.afterEach(async () => {
  const admin = adminClient();

  // Codes and tokens go with their client (`on delete cascade`).
  // Each step's error is checked: a cleanup that fails must fail the test.
  if (clients.length > 0) {
    const { error } = await admin
      .from("mcp_clients")
      .delete()
      .in("id", clients.splice(0));
    expect(error).toBeNull();
  }
  const deleted = await Promise.all(
    accounts.splice(0).map(id => admin.auth.admin.deleteUser(id)),
  );
  expect(deleted.map(({ error }) => error)).toEqual(deleted.map(() => null));
  // After the accounts: a role still held cannot go.
  const dropped = await Promise.all(
    roles.splice(0).map(id => admin.from("roles").delete().eq("id", id)),
  );
  expect(dropped.map(({ error }) => error)).toEqual(dropped.map(() => null));
});

/** Registers a throwaway public client, the way Claude does (RFC 7591). */
async function registerClient(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const response = await request.post("/api/oauth/register", {
    data: { client_name: name, redirect_uris: [REDIRECT_URI] },
  });
  expect(response.status(), await response.text()).toBe(201);

  const clientId = ((await response.json()) as { client_id: string }).client_id;
  clients.push(clientId);

  return clientId;
}

/**
 * A signed-in page for a fresh account holding only the rights `keys` names,
 * through a throwaway role — or none at all. Returns the account's id.
 */
async function accountWith(
  browser: Browser,
  keys: string[],
): Promise<{ page: Page; userId: string }> {
  const admin = adminClient();
  const email = uniqueEmail("e2e-mcp");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const userId = data.user?.id as string;
  accounts.push(userId);

  if (keys.length > 0) {
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { data: role } = await admin
      .from("roles")
      .insert({ key: `mcp-e2e-${suffix}`, label: `Connecteur ${suffix}` })
      .select("id")
      .single();
    roles.push(role?.id as string);
    await admin
      .from("role_permissions")
      .insert(keys.map(key => ({ role_id: role?.id, permission_key: key })));
    await admin
      .from("user_roles")
      .insert({ user_id: userId, role_id: role?.id });
  }

  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await loginViaOtp(page, email, { asAdmin: false });

  return { page, userId };
}

/** Clicks one of the consent buttons and returns where the client is sent. */
async function decide(page: Page, button: "Autoriser" | "Refuser") {
  const callback = page.waitForRequest(req =>
    req.url().startsWith(REDIRECT_URI),
  );
  await page.getByRole("button", { name: button }).click();

  return new URL((await callback).url());
}

/** The authorize path a client opens, with its PKCE pair (S256). */
function authorizeUrl(clientId: string) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "e2e-state",
  });

  return { href: `/oauth/authorize?${query}`, verifier, challenge };
}

/** Trades the code for an access token at Boardmate's token endpoint. */
async function exchange(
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

/** One JSON-RPC call to the connector, as an MCP client sends it. */
async function rpc(
  request: APIRequestContext,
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
  response: APIResponse,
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

    const server = await request.get("/.well-known/oauth-authorization-server");
    expect(server.status()).toBe(200);
    const { issuer } = (await server.json()) as { issuer: string };
    // The app's own origin, as the server names it: `next start` answers
    // `localhost` whatever host the call came in on, so only the port is fixed.
    expect(new URL(issuer).port).toBe("3000");

    const metadata = await request.get("/.well-known/oauth-protected-resource");
    expect(metadata.ok()).toBe(true);
    expect((await metadata.json()).authorization_servers).toEqual([issuer]);
  });

  test("lets an allowed account authorise Claude, then reads as that account", {
    tag: "@critical",
  }, async ({ page, request }) => {
    const clientId = await registerClient(request, "Claude E2E");
    const { href, verifier } = authorizeUrl(clientId);

    await page.goto(href);
    await expect(page.getByText("Claude E2E", { exact: true })).toBeVisible();
    // The address the code goes to, which no client can dress up.
    await expect(
      page.getByText("127.0.0.1:3000", { exact: true }),
    ).toBeVisible();

    const redirected = await decide(page, "Autoriser");

    expect(redirected.searchParams.get("state")).toBe("e2e-state");
    const token = await exchange(
      request,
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

  test("asks again on a second authorisation", async ({ page, request }) => {
    const clientId = await registerClient(request, "Claude E2E encore");

    await page.goto(authorizeUrl(clientId).href);
    const first = await decide(page, "Autoriser");
    expect(first.searchParams.get("code")).not.toBeNull();

    // Same client, already approved once: the question is put again.
    const { href } = authorizeUrl(clientId);
    await page.goto(href);

    await expect(page.getByRole("button", { name: "Autoriser" })).toBeVisible();
    await expect(page).toHaveURL(href);
  });

  test("hands the client a refusal, and no code, on « Refuser »", async ({
    page,
    request,
  }) => {
    const clientId = await registerClient(request, "Claude E2E refus");
    await page.goto(authorizeUrl(clientId).href);

    const redirected = await decide(page, "Refuser");

    expect(redirected.searchParams.get("error")).toBe("access_denied");
    expect(redirected.searchParams.get("code")).toBeNull();
  });

  test("shows a bad response type or challenge as invalid, never redirecting", async ({
    browser,
    request,
  }) => {
    // Registration is open: the redirect URI may be an attacker's. Without a
    // click, the account must stay on Boardmate — with or without the right.
    const { page } = await accountWith(browser, []);
    const clientId = await registerClient(request, "Claude E2E invalide");
    const bounced: string[] = [];
    page.on("request", req => {
      if (req.url().startsWith(REDIRECT_URI)) {
        bounced.push(req.url());
      }
    });

    for (const [name, value] of [
      ["response_type", "x"],
      ["code_challenge", "abc"],
    ]) {
      const url = new URL(authorizeUrl(clientId).href, ORIGIN);
      url.searchParams.set(name, value);
      const href = `${url.pathname}${url.search}`;
      await page.goto(href);

      await expect(page).toHaveURL(href);
      await expect(
        page.getByText("Cette demande n'est pas valide."),
      ).toBeVisible();
    }
    expect(bounced).toEqual([]);
  });

  test("tells an account without the right that it has no access", async ({
    browser,
    request,
  }) => {
    const { page } = await accountWith(browser, []);
    const clientId = await registerClient(request, "Claude E2E sans droit");
    const { href } = authorizeUrl(clientId);
    await page.goto(href);

    await expect(page).toHaveURL(href);
    await expect(
      page.getByText("Ton compte n'a pas accès au connecteur Claude."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Autoriser" })).toHaveCount(
      0,
    );
  });

  test("turns « Autoriser » into a refusal once the right is gone", async ({
    browser,
    request,
  }) => {
    const { page, userId } = await accountWith(browser, ["mcp.use"]);
    const clientId = await registerClient(request, "Claude E2E retiré");
    await page.goto(authorizeUrl(clientId).href);
    await expect(page.getByRole("button", { name: "Autoriser" })).toBeVisible();

    // The right is taken away while the page sits open.
    await adminClient().from("user_roles").delete().eq("user_id", userId);

    const redirected = await decide(page, "Autoriser");

    expect(redirected.searchParams.get("error")).toBe("access_denied");
    expect(redirected.searchParams.get("code")).toBeNull();
  });

  test("brings a signed-out account back to the same authorization page", async ({
    browser,
    request,
  }) => {
    const email = uniqueEmail("e2e-mcp-out");
    accounts.push(await createAdminAccount(email));

    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    const clientId = await registerClient(request, "Claude E2E déconnecté");
    const { href, challenge } = authorizeUrl(clientId);

    await page.goto(href);
    await expect(page).toHaveURL(`/login?next=${encodeURIComponent(href)}`);

    await page.getByLabel("Adresse e-mail").fill(email);
    await page.getByRole("button", { name: "Recevoir un code" }).click();
    await expect(page.getByText("Entre ton code")).toBeVisible();
    await page
      .getByLabel("Code de connexion")
      .fill(await waitForLoginCode(email));
    await page.getByRole("button", { name: "Se connecter" }).click();

    await expect(page).toHaveURL(href);
    expect(new URL(page.url()).searchParams.get("code_challenge")).toBe(
      challenge,
    );
    await expect(page.getByRole("button", { name: "Autoriser" })).toBeVisible();

    await context.close();
  });

  test("shows a hostile client name as text", async ({ page, request }) => {
    const name = "<b>x</b>".repeat(13).slice(0, 100);
    const clientId = await registerClient(request, name);

    await page.goto(authorizeUrl(clientId).href);

    await expect(page.getByText(name, { exact: true })).toBeVisible();
  });
});
