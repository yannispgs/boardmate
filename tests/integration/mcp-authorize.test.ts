import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  type AuthorizeRequest,
  checkAuthorizeRequest,
  decideAuthorization,
} from "@/lib/mcp/authorize";

import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";
import { goesTo } from "./table";

// The authorization page and its decision, on the real base: which requests
// are shown the consent card, and which never leave Boardmate. Only a click on
// the consent card sends the account to the client — registration is open, so
// a registered redirect URI may be anybody's (RFC 9700 §4.11.2).

const CALLBACK = "https://claude.ai/api/mcp/auth_callback?a=1";
const OTHER_CALLBACK = "https://evil.example/cb";
const UNKNOWN_CLIENT = "6f1c2c0e-6a0b-4c3e-9d0e-2f4a1b3c5d7e";
const STATE = "s t&u=é/#+%";

let admin: TestUser;
let stranger: TestUser;
let clientId: string;
let verifier: string;

function request(overrides: Partial<AuthorizeRequest> = {}): AuthorizeRequest {
  return {
    responseType: "code",
    clientId,
    redirectUri: CALLBACK,
    codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
    codeChallengeMethod: "S256",
    state: STATE,
    ...overrides,
  };
}

/** The query of a URL as a plain object, for whole-value assertions. */
function queryOf(url: string): Record<string, string> {
  return Object.fromEntries(
    new URL(url, "https://boardmate.test").searchParams,
  );
}

beforeAll(async () => {
  [admin, stranger] = await Promise.all([
    createTestUser(),
    createTestUser({ admin: false }),
  ]);

  const { data, error } = await serviceClient()
    .from("mcp_clients")
    .insert({
      name: "Claude",
      redirect_uris: [CALLBACK, "http://localhost:8765/callback"],
    })
    .select("id")
    .single();
  if (error) {
    throw error;
  }
  clientId = data.id;
  verifier = randomBytes(32).toString("base64url");
});

afterAll(async () => {
  await Promise.all([admin, stranger].map(u => u && deleteTestUser(u.id)));
  if (clientId) {
    await serviceClient().from("mcp_clients").delete().eq("id", clientId);
  }
});

describe("MCP — the authorization page", () => {
  it.each([
    ["a client id that is not one", { clientId: "nope" }],
    ["an unknown client", { clientId: UNKNOWN_CLIENT }],
    ["no redirect URI", { redirectUri: undefined }],
    [
      "a redirect URI the client did not register",
      { redirectUri: OTHER_CALLBACK },
    ],
    [
      "a registered URI with something added",
      { redirectUri: `${CALLBACK}&b=2` },
    ],
  ])("shows %s as invalid, without redirecting", async (_, overrides) => {
    const view = await checkAuthorizeRequest(
      authedClient(admin.accessToken),
      request(overrides),
    );

    expect(view).toEqual({ view: "invalid" });
  });

  it.each([
    ["no response type", { responseType: undefined }],
    ["a response type other than code", { responseType: "token" }],
    ["a made-up response type", { responseType: "x" }],
    ["no PKCE method", { codeChallengeMethod: undefined }],
    ["the plain PKCE method", { codeChallengeMethod: "plain" }],
    ["no code challenge", { codeChallenge: undefined }],
    ["a code challenge too short", { codeChallenge: "abc" }],
    ["a code challenge too long", { codeChallenge: "a".repeat(44) }],
    [
      "a code challenge with a character base64url has not",
      { codeChallenge: `${"a".repeat(42)}=` },
    ],
  ])(
    "shows %s as invalid, without redirecting to the registered URI",
    async (_, overrides) => {
      for (const user of [admin, stranger]) {
        const view = await checkAuthorizeRequest(
          authedClient(user.accessToken),
          request(overrides),
        );

        expect(view).toEqual({ view: "invalid" });
      }
    },
  );

  it("never bounces to an attacker's registered URI: a bad response type shows the invalid card", async () => {
    const phishing = "https://phishing.example/";
    const { data, error } = await serviceClient()
      .from("mcp_clients")
      .insert({ name: "Claude", redirect_uris: [phishing] })
      .select("id")
      .single();
    if (error) {
      throw error;
    }

    try {
      for (const overrides of [
        { responseType: "x" },
        { codeChallenge: "abc" },
      ]) {
        const view = await checkAuthorizeRequest(
          authedClient(stranger.accessToken),
          request({ clientId: data.id, redirectUri: phishing, ...overrides }),
        );

        expect(view).toEqual({ view: "invalid" });
      }
    } finally {
      await serviceClient().from("mcp_clients").delete().eq("id", data.id);
    }
  });

  it("tells an account without mcp.use so", async () => {
    const view = await checkAuthorizeRequest(
      authedClient(stranger.accessToken),
      request(),
    );

    expect(view).toEqual({ view: "forbidden" });
  });

  it("asks an account holding mcp.use, naming the client and its host", async () => {
    const view = await checkAuthorizeRequest(
      authedClient(admin.accessToken),
      request(),
    );

    expect(view).toEqual({
      view: "consent",
      clientName: "Claude",
      host: "claude.ai",
    });
  });
});

describe("MCP — the decision", () => {
  it("approves: a code and the state, added to the URI's own query", async () => {
    const url = await decideAuthorization(
      authedClient(admin.accessToken),
      request(),
      true,
    );

    expect(url.startsWith("https://claude.ai/api/mcp/auth_callback?a=1&")).toBe(
      true,
    );
    expect(queryOf(url)).toEqual({
      a: "1",
      code: expect.stringMatching(/^bm_code_/),
      state: STATE,
    });
  });

  it("leaves state out when the client sent none", async () => {
    const url = await decideAuthorization(
      authedClient(admin.accessToken),
      request({
        state: undefined,
        redirectUri: "http://localhost:8765/callback",
      }),
      true,
    );

    expect(url).toMatch(
      /^http:\/\/localhost:8765\/callback\?code=bm_code_[\w-]+$/,
    );
    expect(url).not.toContain("state=");
  });

  it("denies: access_denied and the state", async () => {
    const url = await decideAuthorization(
      authedClient(admin.accessToken),
      request(),
      false,
    );

    expect(queryOf(url)).toEqual({
      a: "1",
      error: "access_denied",
      state: STATE,
    });
  });

  it("answers access_denied to an approval from an account without mcp.use", async () => {
    const url = await decideAuthorization(
      authedClient(stranger.accessToken),
      request(),
      true,
    );

    expect(queryOf(url)).toEqual({
      a: "1",
      error: "access_denied",
      state: STATE,
    });
  });

  it.each([
    ["a missing code challenge", { codeChallenge: undefined }],
    ["a code challenge too short", { codeChallenge: "abc" }],
    [
      "a code challenge with a character base64url has not",
      { codeChallenge: `${"a".repeat(42)}=` },
    ],
    ["the plain PKCE method", { codeChallengeMethod: "plain" }],
    ["a response type other than code", { responseType: "token" }],
  ])(
    "never redirects %s, even on a click: back to the page instead",
    async (_, overrides) => {
      for (const approve of [true, false]) {
        const url = await decideAuthorization(
          authedClient(admin.accessToken),
          request(overrides),
          approve,
        );

        expect(url.startsWith("/oauth/authorize?")).toBe(true);
        expect(url).not.toContain("error=");
      }
    },
  );

  it.each([
    ["an unknown client", { clientId: UNKNOWN_CLIENT }],
    [
      "a redirect URI the client did not register",
      { redirectUri: OTHER_CALLBACK },
    ],
  ])("never redirects %s: back to the page instead", async (_, overrides) => {
    for (const approve of [true, false]) {
      const url = await decideAuthorization(
        authedClient(admin.accessToken),
        request(overrides),
        approve,
      );

      expect(url.startsWith("/oauth/authorize?")).toBe(true);
      expect(url).not.toContain("error=");
    }
  });

  /**
   * The account's client, with the code request taken in hand: `before` runs
   * just before `mcp_issue_code` goes out.
   */
  function issuingClient(before: () => Promise<void>) {
    return authedClient(admin.accessToken, async (input, init) => {
      if (goesTo(input, "/rpc/mcp_issue_code")) {
        await before();
      }

      return fetch(input, init);
    });
  }

  it("sends the base's own refusal back to the client: the client went meanwhile", async () => {
    const { data, error } = await serviceClient()
      .from("mcp_clients")
      .insert({ name: "Claude éphémère", redirect_uris: [CALLBACK] })
      .select("id")
      .single();
    if (error) {
      throw error;
    }
    const goneClient = async () => {
      await serviceClient().from("mcp_clients").delete().eq("id", data.id);
    };

    try {
      const url = await decideAuthorization(
        issuingClient(goneClient),
        request({ clientId: data.id }),
        true,
      );

      expect(url.startsWith("https://claude.ai/")).toBe(true);
      expect(queryOf(url)).toEqual({
        a: "1",
        error: "access_denied",
        state: STATE,
      });
    } finally {
      await goneClient();
    }
  });
});
