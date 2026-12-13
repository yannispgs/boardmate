import { isGateRefusal } from "@/lib/auth/gate-refusal";
import { depositLoginPass, reportAppRefusal } from "@/lib/auth/login-pass";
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
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"), origin);

  if (code) {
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

    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return redirectTo(next);
    }
    if (isGateRefusal(error)) {
      await reportAppRefusal({ authCode: code });
    }
  }

  return redirectTo("/login?error=link");
}
