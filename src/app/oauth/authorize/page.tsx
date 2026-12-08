import type { Metadata } from "next";

import { CenteredCard } from "@/components/CenteredCard";
import {
  checkAuthorizeRequest,
  readAuthorizeRequest,
} from "@/lib/mcp/authorize";
import { createClient } from "@/lib/supabase/server";

import { decide } from "./actions";
import { ConsentCard } from "./consent-card";

export const metadata: Metadata = {
  title: "Accès à Boardmate",
};

/**
 * Boardmate's authorization endpoint, where Claude (or Claude Code) sends an
 * account to let it read Boardmate on its behalf. Reached signed in: the proxy
 * sends anyone else to the login page, which brings them back here with the
 * same query — PKCE challenge and state included.
 *
 * Only an account holding `mcp.use` is offered the choice, and it is offered
 * it every time; the others are told why. An invalid request — unknown client,
 * unregistered redirect URI, bad response type or PKCE challenge — is refused
 * here and sent nowhere: the client is redirected to only after a click.
 */
export default async function AuthorizePage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const query = await searchParams;
  const request = readAuthorizeRequest(name => query[name]);
  const supabase = await createClient();
  const view = await checkAuthorizeRequest(supabase, request);

  if (view.view === "invalid") {
    return (
      <CenteredCard title="Accès à Boardmate">
        <p>
          Cette demande n&apos;est pas valide. Relance la connexion depuis
          Claude.
        </p>
      </CenteredCard>
    );
  }

  if (view.view === "forbidden") {
    return (
      <CenteredCard title="Accès à Boardmate">
        <p>
          Ton compte n&apos;a pas accès au connecteur Claude. Demande à un
          administrateur de te l&apos;ouvrir.
        </p>
      </CenteredCard>
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <ConsentCard
      clientName={view.clientName}
      email={user?.email ?? ""}
      host={view.host}
      request={request}
      failed={query.error === "decision"}
      action={decide}
    />
  );
}
