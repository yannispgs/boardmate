import { isGateRefusal } from "@/lib/auth/gate-refusal";
import {
  depositLoginPass,
  reportAppRefusal,
  revokeLoginPass,
} from "@/lib/auth/login-pass";
import { safeNextPath } from "@/lib/auth/next-path";
import { createClient } from "@/lib/supabase/server";

/**
 * A redirect to a path of this site, relative: `request.url` names the host
 * the server listens on (`localhost` under `next start`), not always the one
 * the browser asked for, and the session cookies just set belong to the
 * latter. The browser resolves a relative `Location` against its own URL.
 */
function redirectTo(path: string): Response {
  return new Response(null, { status: 307, headers: { Location: path } });
}

/**
 * Magic-link landing route. Supabase redirects here with a `?code=...` after
 * the user clicks the email link; we exchange it for a session cookie and
 * forward to the originally requested page (`?next=`, only if it is one of
 * ours — see {@link safeNextPath}), defaulting to home.
 *
 * The address is not known here: the login pass is deposited for the account
 * the link's PKCE code belongs to.
 *
 * Every request takes the same path, a missing code included (sent as an
 * empty one): the route never branches on what the visitor sent. The
 * database answers for it: a code no account owns (a missing one included)
 * is `unknown`, no pass is stored, and the code is not exchanged — GoTrue
 * could only refuse it, and the attempt would clear the PKCE verifier cookie
 * of a link still pending in this browser. Its one cost is that RPC. Whether
 * a session opens is decided by GoTrue and the login gate only.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code") ?? "";
  const next = safeNextPath(searchParams.get("next"), origin);

  let pass: Awaited<ReturnType<typeof depositLoginPass>>;
  try {
    pass = await depositLoginPass({ via: "link", authCode: code });
  } catch (error) {
    // Without a pass the gate refuses the session: same page as a dead link.
    console.error("auth callback: login pass not deposited", error);

    return redirectTo("/login?error=link");
  }
  if (pass === "blocked_ip") {
    return redirectTo("/acces-bloque");
  }
  if (pass === "unknown") {
    return redirectTo("/login?error=link");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (!error) {
    return redirectTo(next);
  }

  // A pass left alive would let this link's session open elsewhere.
  await revokeLoginPass({ authCode: code });
  if (isGateRefusal(error)) {
    await reportAppRefusal({ authCode: code });
  }

  return redirectTo("/login?error=link");
}
