import { loginViaOtp, uniqueEmail } from "./utils/auth";
import { waitForLoginCode } from "./utils/mailpit";
import {
  authorizeUrl,
  decide,
  exchange,
  ORIGIN,
  REDIRECT_URI,
  registerClient as registerOAuthClient,
} from "./utils/mcp";
import { adminClient, createAdminAccount } from "./utils/supabase";
import {
  type APIRequestContext,
  type APIResponse,
  type Browser,
  expect,
  type Page,
  test,
} from "./utils/test";

/**
 * The Claude connector, driven the way Claude drives it, against Boardmate's
 * own OAuth server: it registers itself, sends the account to
 * `/oauth/authorize`, trades the code for a token and calls `/api/mcp` with it.
 */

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

/** Registers a throwaway client and remembers it for the cleanup. */
async function registerClient(
  request: APIRequestContext,
  name: string,
  redirectUri?: string,
): Promise<string> {
  const clientId = await registerOAuthClient(request, name, redirectUri);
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

  test("sends the answer to the client before the page has hydrated too", async ({
    browser,
    request,
  }) => {
    // The form is then a plain POST answered by a redirect to the client, and
    // Chrome holds that redirect to the policy's `form-action`. Without
    // JavaScript, it stays that way. Another origin than the app's: `localhost`
    // answers for the same server under another name.
    const target = REDIRECT_URI.replace("127.0.0.1", "localhost");
    const clientId = await registerClient(
      request,
      "Claude E2E sans script",
      target,
    );
    const context = await browser.newContext({
      storageState: "tests/e2e/.auth/user.json",
      javaScriptEnabled: false,
    });
    const page = await context.newPage();

    await page.goto(authorizeUrl(clientId, target).href);
    const redirected = page.waitForRequest(req => req.url().startsWith(target));
    await page.getByRole("button", { name: "Autoriser" }).click();

    const { searchParams } = new URL((await redirected).url());
    expect(searchParams.get("code")).not.toBeNull();
    // Arrived there, not stopped on the way (the client's page asks to log in:
    // the session is the other name's).
    await page.waitForURL(url => url.hostname === "localhost");

    await context.close();
  });

  test("shows a hostile client name as text", async ({ page, request }) => {
    const name = "<b>x</b>".repeat(13).slice(0, 100);
    const clientId = await registerClient(request, name);

    await page.goto(authorizeUrl(clientId).href);

    await expect(page.getByText(name, { exact: true })).toBeVisible();
  });
});
