import { createHash, randomBytes } from "node:crypto";

import { localSupabaseEnv } from "./env";

const REDIRECT_URI = "http://127.0.0.1:3000/integration-mcp-callback";

/**
 * A real connector token for `accessToken`'s account, minted the way Claude
 * gets one: register a client, open the authorize URL, approve as the account,
 * trade the code. Returns the token and the client to delete afterwards.
 */
export async function connectorToken(
  accessToken: string,
): Promise<{ token: string; clientId: string }> {
  const { url, anonKey } = localSupabaseEnv();
  const auth = `${url}/auth/v1`;
  const asAccount = { apikey: anonKey, Authorization: `Bearer ${accessToken}` };

  const registered = await fetch(`${auth}/oauth/clients/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Claude intégration",
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
    }),
  });
  const { client_id: clientId } = (await registered.json()) as {
    client_id: string;
  };

  const verifier = randomBytes(32).toString("base64url");
  const authorize = await fetch(
    `${auth}/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    })}`,
    { redirect: "manual" },
  );
  const authorizationId = new URL(
    authorize.headers.get("location") ?? "",
  ).searchParams.get("authorization_id");

  // Reading the request ties it to the account, as the consent page does.
  await fetch(`${auth}/oauth/authorizations/${authorizationId}`, {
    headers: asAccount,
  });
  const consent = await fetch(
    `${auth}/oauth/authorizations/${authorizationId}/consent`,
    {
      method: "POST",
      headers: { ...asAccount, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve" }),
    },
  );
  const { redirect_url } = (await consent.json()) as { redirect_url: string };

  const exchanged = await fetch(`${auth}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: new URL(redirect_url).searchParams.get("code") ?? "",
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
    }),
  });
  const { access_token } = (await exchanged.json()) as { access_token: string };

  return { token: access_token, clientId };
}
