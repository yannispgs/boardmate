import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CenteredCard } from "@/components/CenteredCard";
import { mayUseConnector } from "@/lib/mcp/access";
import { createClient } from "@/lib/supabase/server";

import { decideAuthorization } from "./actions";

export const metadata: Metadata = {
  title: "Accès à Boardmate",
};

/**
 * Where the client sends the account back — the one thing on this page a
 * client cannot choose to look like somebody else: any client may call itself
 * « Claude », only Claude's own address is `claude.ai`.
 */
function hostOf(uri: string): string {
  try {
    return new URL(uri).host || uri;
  } catch {
    return uri;
  }
}

const buttonClass =
  "flex-1 rounded-lg px-3 py-2 font-medium transition disabled:opacity-60";

/**
 * Where Supabase Auth sends an account asked to let Claude (or Claude Code)
 * read Boardmate on its behalf — the `authorization_url_path` of the OAuth
 * server. Reached signed in: the proxy sends anyone else to the login page,
 * and the login brings them back here with the same `authorization_id`.
 *
 * Only an account holding `mcp.use` is offered the choice; the others are told
 * why, and the request is left to expire.
 */
export default async function ConsentPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ authorization_id?: string; error?: string }>;
}>) {
  const { authorization_id: authorizationId, error } = await searchParams;

  if (!authorizationId) {
    return (
      <CenteredCard title="Accès à Boardmate">
        <p>
          Cette page s&apos;ouvre depuis Claude, quand tu y ajoutes Boardmate.
          Il n&apos;y a rien à autoriser ici.
        </p>
      </CenteredCard>
    );
  }

  const supabase = await createClient();

  if (!(await mayUseConnector(supabase))) {
    return (
      <CenteredCard title="Accès à Boardmate">
        <p>
          Ton compte n&apos;a pas accès au connecteur Claude. Demande à un
          administrateur de te l&apos;ouvrir.
        </p>
      </CenteredCard>
    );
  }

  const { data: details, error: detailsError } =
    await supabase.auth.oauth.getAuthorizationDetails(authorizationId);

  if (detailsError || !details) {
    return (
      <CenteredCard title="Accès à Boardmate">
        <p>
          Cette demande a expiré ou n&apos;est plus valide. Relance la connexion
          depuis Claude.
        </p>
      </CenteredCard>
    );
  }

  // Approved before for the same access: Supabase answers with where to go.
  if (!("authorization_id" in details)) {
    redirect(details.redirect_url);
  }

  return (
    <CenteredCard title="Accès à Boardmate">
      <p>
        <strong>{details.client.name}</strong> demande à consulter Boardmate en
        ton nom ({details.user.email}).
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Après ton accord, tu seras renvoyé vers{" "}
        <strong className="break-all">{hostOf(details.redirect_uri)}</strong>.
        Si ce n&apos;est pas l&apos;outil que tu viens d&apos;ouvrir, refuse.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-600 dark:text-zinc-300">
        <li>
          Lecture seule : les parties, les joueurs, les jeux et les stats.
        </li>
        <li>Il ne voit que ce que tu vois dans l&apos;app.</li>
        <li>Il ne peut rien créer, modifier ni supprimer.</li>
      </ul>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          La réponse n&apos;a pas pu être enregistrée. Réessaie.
        </p>
      )}
      <form action={decideAuthorization} className="flex gap-3">
        <input type="hidden" name="authorization_id" value={authorizationId} />
        <button
          type="submit"
          name="decision"
          value="deny"
          className={`${buttonClass} border border-black/15 dark:border-white/15`}
        >
          Refuser
        </button>
        <button
          type="submit"
          name="decision"
          value="approve"
          className={`${buttonClass} bg-indigo-600 text-white hover:bg-indigo-500`}
        >
          Autoriser
        </button>
      </form>
    </CenteredCard>
  );
}
