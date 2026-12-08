import type { SupabaseClient } from "@supabase/supabase-js";

import { mayUseConnector } from "@/lib/mcp/access";
import { isClientId, oauthErrorFor } from "@/lib/mcp/oauth-params";
import { clientRedirect } from "@/lib/mcp/redirect";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Boardmate's authorization endpoint (RFC 6749 §4.1.1, PKCE RFC 7636): what
 * `/oauth/authorize` shows, and where its decision sends the account. The
 * rules on the client, the redirect URI and the code live in the database
 * (`mcp_client`, `mcp_issue_code`); this decides between the page and the
 * client.
 *
 * Nothing goes back to a redirect URI before `mcp_client` has found it among
 * the client's registered ones: until then an error stays on the page — an
 * open redirect otherwise.
 */

export interface AuthorizeRequest {
  responseType?: string;
  clientId?: string;
  redirectUri?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  state?: string;
}

/** Each field of the request and its name in the query. */
const PARAMS = {
  responseType: "response_type",
  clientId: "client_id",
  redirectUri: "redirect_uri",
  codeChallenge: "code_challenge",
  codeChallengeMethod: "code_challenge_method",
  state: "state",
} as const satisfies Record<keyof AuthorizeRequest, string>;

const AUTHORIZE_PATH = "/oauth/authorize";

/**
 * A PKCE S256 challenge: 32 bytes of SHA-256 in base64url, unpadded (RFC 7636
 * §4.2). Checked here so a bad one is answered before the account is asked
 * (§4.4.1); the authority is `mcp_issue_code`, which applies the same pattern.
 */
export const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

/**
 * The request read from the page's query or from the consent form. A repeated
 * parameter (RFC 6749 §3.1) or an empty one reads as absent.
 */
export function readAuthorizeRequest(
  get: (name: string) => unknown,
): AuthorizeRequest {
  const request: AuthorizeRequest = {};

  for (const [field, name] of Object.entries(PARAMS)) {
    const value = get(name);
    if (typeof value === "string" && value !== "") {
      request[field as keyof AuthorizeRequest] = value;
    }
  }

  return request;
}

/** The request as query parameters, absent ones left out. */
export function authorizeParams(
  request: AuthorizeRequest,
): Record<string, string> {
  const params: Record<string, string> = {};

  for (const [field, name] of Object.entries(PARAMS)) {
    const value = request[field as keyof AuthorizeRequest];
    if (value !== undefined) {
      params[name] = value;
    }
  }

  return params;
}

/** The authorization page for the same request, with `extra` added. */
export function authorizePagePath(
  request: AuthorizeRequest,
  extra: Record<string, string> = {},
): string {
  return `${AUTHORIZE_PATH}?${new URLSearchParams({ ...authorizeParams(request), ...extra })}`;
}

/**
 * Where the client sends the account back — the one thing on the page a
 * client cannot choose to look like somebody else: any client may call itself
 * « Claude », only Claude's own address is `claude.ai`.
 */
export function hostOf(uri: string): string {
  try {
    return new URL(uri).host || uri;
  } catch {
    return uri;
  }
}

type Screened =
  | { view: "invalid" }
  | { view: "redirect"; url: string }
  | {
      view: "valid";
      clientId: string;
      redirectUri: string;
      clientName: string;
      codeChallenge: string;
    };

/**
 * The checks that come before the account's answer, in order: the client and
 * its redirect URI (an error stays on the page), then the response type and
 * PKCE method and challenge (an error goes back to the client).
 */
async function screen(
  supabase: SupabaseClient<Database>,
  request: AuthorizeRequest,
): Promise<Screened> {
  const { clientId, redirectUri, state } = request;

  if (!clientId || !isClientId(clientId) || !redirectUri) {
    return { view: "invalid" };
  }

  const { data, error } = await supabase.rpc("mcp_client", {
    p_client_id: clientId,
    p_redirect_uri: redirectUri,
  });
  const client = data?.[0];

  if (error || !client) {
    return { view: "invalid" };
  }

  if (
    request.responseType !== "code" ||
    request.codeChallengeMethod !== "S256" ||
    !request.codeChallenge ||
    !CODE_CHALLENGE.test(request.codeChallenge)
  ) {
    return {
      view: "redirect",
      url: clientRedirect(redirectUri, { error: "invalid_request", state }),
    };
  }

  return {
    view: "valid",
    clientId,
    redirectUri,
    clientName: client.name,
    codeChallenge: request.codeChallenge,
  };
}

export type AuthorizeView =
  | { view: "invalid" }
  | { view: "redirect"; url: string }
  | { view: "forbidden" }
  | { view: "consent"; clientName: string; host: string };

/**
 * What the authorization page shows for a request. The consent card is shown
 * every time: an approval is never remembered.
 */
export async function checkAuthorizeRequest(
  supabase: SupabaseClient<Database>,
  request: AuthorizeRequest,
): Promise<AuthorizeView> {
  const screened = await screen(supabase, request);

  if (screened.view !== "valid") {
    return screened;
  }
  if (!(await mayUseConnector(supabase))) {
    return { view: "forbidden" };
  }

  return {
    view: "consent",
    clientName: screened.clientName,
    host: hostOf(screened.redirectUri),
  };
}

/**
 * Where the account's answer sends it. The form is anybody's to post, so the
 * request is checked again from the start, and the right too: an account that
 * lost `mcp.use` while the page sat open is answered `access_denied`.
 *
 * An OAuth error from `mcp_issue_code` (`invalid_request`, should its check of
 * the challenge ever differ from {@link CODE_CHALLENGE}) goes back to the
 * client — retrying cannot fix it; any other failure goes back to the page, to
 * try again.
 */
export async function decideAuthorization(
  supabase: SupabaseClient<Database>,
  request: AuthorizeRequest,
  approve: boolean,
): Promise<string> {
  const screened = await screen(supabase, request);

  if (screened.view === "invalid") {
    return authorizePagePath(request);
  }
  if (screened.view === "redirect") {
    return screened.url;
  }

  const { clientId, redirectUri, codeChallenge } = screened;
  const { state } = request;

  if (!approve || !(await mayUseConnector(supabase))) {
    return clientRedirect(redirectUri, { error: "access_denied", state });
  }

  const { data: code, error } = await supabase.rpc("mcp_issue_code", {
    p_client_id: clientId,
    p_redirect_uri: redirectUri,
    p_code_challenge: codeChallenge,
  });

  if (error) {
    const oauth = oauthErrorFor(error);
    /* c8 ignore next 3 -- network or server failure: retry from the page */
    if (oauth.status !== 400) {
      return authorizePagePath(request, { error: "decision" });
    }

    return clientRedirect(redirectUri, { error: oauth.error, state });
  }

  return clientRedirect(redirectUri, { code, state });
}
