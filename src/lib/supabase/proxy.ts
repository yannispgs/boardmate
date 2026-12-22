import { type CookieOptions, createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

import { BLOCKED_HEADER, BLOCKED_PATH } from "@/lib/auth/blocked";
import { clientOrigin } from "@/lib/auth/client-origin";
import { isIpBlocked } from "@/lib/auth/login-pass";
import { requirePublicEnv } from "@/lib/env";
import { authCookieOptions } from "@/lib/supabase/cookie-options";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Paths reachable without an authenticated session.
 *
 * `/api/mcp` and its protected-resource metadata are not open: the Claude
 * connector carries no cookie, it sends an OAuth bearer token, and the route
 * itself refuses a request without a valid one (401) — a redirect to the login
 * page would only hide that answer from the client that needs it to sign in.
 * Boardmate's OAuth endpoints (metadata, registration, token) are called by
 * that same client, without a cookie either. `/api/security/notify` is called
 * by the database (pg_net), which has no session; the route checks its own
 * bearer secret (401 without it).
 */
const PUBLIC_PATHS = [
  "/login",
  BLOCKED_PATH,
  "/auth",
  "/api/mcp",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-authorization-server",
  "/api/oauth/register",
  "/api/oauth/token",
  "/api/security/notify",
];

/**
 * The owner's screens. Anyone else — administrators included — gets a real
 * 404, as for a page that does not exist. The page's own `notFound()` cannot
 * give that status: the root `loading.tsx` has the response streaming (200)
 * before the page decides. The database refuses them anyway (`BMOWN`).
 */
const OWNER_PATHS = ["/admin/connexions", "/admin/incidents"];

/** Where a refused owner path is rewritten: a route that does not exist. */
const NOT_FOUND_PATH = "/_owner-only";

function isUnder(paths: string[], pathname: string): boolean {
  return paths.some(p => pathname === p || pathname.startsWith(`${p}/`));
}

function isPublicPath(pathname: string): boolean {
  return isUnder(PUBLIC_PATHS, pathname);
}

/**
 * The login page, remembering the page that was asked for so that signing in
 * leads back to it — the authorization page of the Claude connector
 * (`/oauth/authorize`), mostly, which is reached signed out and must be come
 * back to with its whole query: client, redirect URI, PKCE challenge, state.
 * The home page needs no reminder: it is where a sign-in lands anyway.
 */
function loginUrl(request: NextRequest): URL {
  const { pathname, search } = request.nextUrl;
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";

  if (pathname !== "/") {
    url.searchParams.set("next", `${pathname}${search}`);
  }

  return url;
}

/** A cookie write that removes the cookie: empty, or already expired. */
function isDeletion({
  value,
  options,
}: {
  value: string;
  options: CookieOptions;
}): boolean {
  const expires = options.expires
    ? new Date(options.expires).getTime()
    : Number.NaN;

  return (
    value === "" ||
    (options.maxAge !== undefined && options.maxAge <= 0) ||
    expires <= Date.now()
  );
}

type CookieWrite = { name: string; value: string; options: CookieOptions };

/**
 * Decides on the cookies Supabase asked to write while checking the session,
 * then applies them (to the request the page sees and to the response).
 *
 * A session GoTrue no longer knows is NOT deleted from the browser: the
 * request may have left with an older session than the browser now holds (it
 * answers late, after a new sign-in), and deleting the cookie would delete the
 * newer one. Signing out deletes the cookie itself. So only a batch that does
 * nothing but delete is dropped. Any other is written whole, even without a
 * user: a refresh token rotated just before GoTrue failed to answer must still
 * reach the browser, with the deletion of the chunks the new session no longer
 * needs.
 */
function applyCookieBatch(
  request: NextRequest,
  response: NextResponse,
  written: CookieWrite[],
  hasUser: boolean,
): NextResponse {
  const kept = hasUser || !written.every(isDeletion) ? written : [];
  if (kept.length === 0) {
    return response;
  }
  for (const { name, value } of kept) {
    request.cookies.set(name, value);
  }
  const applied = NextResponse.next({ request });
  for (const { name, value, options } of kept) {
    applied.cookies.set(name, value, options);
  }

  return applied;
}

/**
 * Turns blocked IPs away, refreshes the Supabase session cookie on every
 * request and gates private routes. Called from the Next.js proxy (the former
 * "middleware"). A blocked IP gets the « Accès bloqué » page in place of
 * whatever it asked for (a rewrite: the page itself is never rewritten, so no
 * loop; static assets never reach the proxy, see its matcher).
 *
 * IMPORTANT: nothing must run between `createServerClient` and `getUser()` —
 * the call is what refreshes expired tokens and rewrites the cookies.
 */
export async function updateSession(
  request: NextRequest,
): Promise<NextResponse> {
  // Only this proxy may say a request is blocked: a visitor's own copy of the
  // header never reaches the page.
  request.headers.delete(BLOCKED_HEADER);

  if (
    request.nextUrl.pathname !== BLOCKED_PATH &&
    (await isIpBlocked(clientOrigin(request.headers).ip))
  ) {
    const url = request.nextUrl.clone();
    url.pathname = BLOCKED_PATH;
    url.search = "";
    const headers = new Headers(request.headers);
    headers.set(BLOCKED_HEADER, "1");

    return NextResponse.rewrite(url, { request: { headers } });
  }

  let response = NextResponse.next({ request });
  const { supabaseUrl, supabaseAnonKey } = requirePublicEnv();
  const userAgent = request.headers.get("user-agent");
  // Cookies Supabase asks to write while checking the session, applied once
  // its answer is known (see below).
  let written: CookieWrite[] = [];

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookieOptions: authCookieOptions,
    // See server.ts: GoTrue must record the browser, not the server runtime.
    ...(userAgent ? { global: { headers: { "User-Agent": userAgent } } } : {}),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        written = [...written, ...cookiesToSet];
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  response = applyCookieBatch(request, response, written, user !== null);

  if (!user && !isPublicPath(request.nextUrl.pathname)) {
    return NextResponse.redirect(loginUrl(request));
  }

  if (isUnder(OWNER_PATHS, request.nextUrl.pathname)) {
    const { data: isOwner } = await supabase.rpc("is_owner");

    if (isOwner !== true) {
      const url = request.nextUrl.clone();
      url.pathname = NOT_FOUND_PATH;
      url.search = "";
      const notFound = NextResponse.rewrite(url, { request });
      // Keep a refreshed session: the cookies `getUser()` may have rewritten.
      for (const cookie of response.cookies.getAll()) {
        notFound.cookies.set(cookie);
      }

      return notFound;
    }
  }

  return response;
}
