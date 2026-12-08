import { describe, expect, it } from "vitest";

import {
  authorizePagePath,
  hostOf,
  readAuthorizeRequest,
} from "@/lib/mcp/authorize";

const QUERY = {
  response_type: "code",
  client_id: "6f1c2c0e-6a0b-4c3e-9d0e-2f4a1b3c5d7e",
  redirect_uri: "https://x/cb?a=1",
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  code_challenge_method: "S256",
  state: "s t&u",
};

describe("readAuthorizeRequest", () => {
  it("reads every parameter", () => {
    const request = readAuthorizeRequest(
      name => QUERY[name as keyof typeof QUERY],
    );

    expect(request).toEqual({
      responseType: "code",
      clientId: QUERY.client_id,
      redirectUri: "https://x/cb?a=1",
      codeChallenge: QUERY.code_challenge,
      codeChallengeMethod: "S256",
      state: "s t&u",
    });
  });

  it("reads a repeated, empty or missing parameter as absent", () => {
    const fields: Record<string, unknown> = {
      response_type: ["code", "token"],
      state: "",
    };
    const request = readAuthorizeRequest(name => fields[name]);

    expect(request).toEqual({});
  });

  it("reads a form the same way", () => {
    const form = new FormData();
    for (const [name, value] of Object.entries(QUERY)) {
      form.set(name, value);
    }

    expect(readAuthorizeRequest(name => form.get(name))).toEqual(
      readAuthorizeRequest(name => QUERY[name as keyof typeof QUERY]),
    );
  });
});

describe("authorizePagePath", () => {
  it("carries the whole request back to the page", () => {
    const request = readAuthorizeRequest(
      name => QUERY[name as keyof typeof QUERY],
    );
    const url = new URL(authorizePagePath(request), "https://boardmate.test");

    expect(url.pathname).toBe("/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual(QUERY);
  });

  it("adds what it is given, and nothing for an absent state", () => {
    const url = new URL(
      authorizePagePath({ clientId: "c" }, { error: "decision" }),
      "https://boardmate.test",
    );

    expect(url.search).toBe("?client_id=c&error=decision");
  });
});

describe("hostOf", () => {
  it("is the host of the address", () => {
    expect(hostOf("https://claude.ai/api/mcp/auth_callback")).toBe("claude.ai");
    expect(hostOf("http://localhost:8765/callback")).toBe("localhost:8765");
  });

  it("is the address itself when it has no host, or is no address", () => {
    expect(hostOf("urn:ietf:wg:oauth:2.0:oob")).toBe(
      "urn:ietf:wg:oauth:2.0:oob",
    );
    expect(hostOf("not a url")).toBe("not a url");
  });
});
