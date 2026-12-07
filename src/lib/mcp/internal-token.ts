import { createPrivateKey, type JsonWebKey, sign } from "node:crypto";

/** How long the internal token lives, in seconds: one `/api/mcp` request's worth. */
const LIFETIME = 300;

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/**
 * The token `/api/mcp` reads the database with, once a Boardmate access token
 * has named the account: a 5-minute ES256 JWT for `userId`, signed with the
 * key Supabase Auth trusts (`MCP_SIGNING_KEY`, a private JWK with its `kid`).
 * The `mcp` claim is what the database keys the connector's read-only on; the
 * app's own sessions never carry it.
 */
export function signInternalToken(userId: string, now = Date.now()): string {
  const raw = process.env.MCP_SIGNING_KEY;
  if (!raw) {
    throw new Error("MCP_SIGNING_KEY manquante");
  }

  const jwk = JSON.parse(raw) as JsonWebKey & { kid: string };
  const iat = Math.floor(now / 1000);
  const data = `${base64url({ alg: "ES256", typ: "JWT", kid: jwk.kid })}.${base64url(
    {
      iss: "boardmate-mcp",
      sub: userId,
      role: "authenticated",
      aud: "authenticated",
      iat,
      exp: iat + LIFETIME,
      mcp: true,
    },
  )}`;
  const signature = sign("sha256", Buffer.from(data), {
    key: createPrivateKey({ key: jwk, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  });

  return `${data}.${signature.toString("base64url")}`;
}
