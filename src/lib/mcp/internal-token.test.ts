import { generateKeyPairSync, verify } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { signInternalToken } from "@/lib/mcp/internal-token";

const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
});
const kid = "test-key";

function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, "base64url").toString());
}

let saved: string | undefined;

beforeEach(() => {
  saved = process.env.MCP_SIGNING_KEY;
  process.env.MCP_SIGNING_KEY = JSON.stringify({
    ...privateKey.export({ format: "jwk" }),
    kid,
  });
});

afterEach(() => {
  if (saved === undefined) {
    delete process.env.MCP_SIGNING_KEY;
  } else {
    process.env.MCP_SIGNING_KEY = saved;
  }
});

describe("signInternalToken", () => {
  it("signs a 5-minute ES256 token for the account, marked mcp", () => {
    const now = 1_800_000_000_000;
    const token = signInternalToken("u1", now);
    const [header, payload, signature] = token.split(".");
    const claims = decode(payload);

    expect(decode(header)).toEqual({ alg: "ES256", typ: "JWT", kid });
    expect(claims).toMatchObject({
      iss: "boardmate-mcp",
      sub: "u1",
      role: "authenticated",
      aud: "authenticated",
      mcp: true,
      iat: now / 1000,
    });
    expect((claims.exp as number) - (claims.iat as number)).toBe(300);
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${payload}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });

  it("refuses to sign without a key", () => {
    delete process.env.MCP_SIGNING_KEY;

    expect(() => signInternalToken("u1")).toThrow("MCP_SIGNING_KEY manquante");
  });
});
