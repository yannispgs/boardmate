import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ScreenHeader } from "@/components/ScreenHeader";
import { createClient } from "@/lib/supabase/server";
import { ConnectionsScreen } from "./_components/ConnectionsScreen";

export const metadata: Metadata = {
  title: "Connexions — Boardmate",
};

/**
 * Administration › Connexions, the owner's alone. Anyone else — administrators
 * included — gets a 404 rather than a refusal: the screen is not theirs to
 * know about. The database refuses them anyway (`BMOWN`); this only spares
 * them an empty page.
 */
export default async function AdminConnectionsPage() {
  const supabase = await createClient();
  const { data: owner, error } = await supabase.rpc("is_owner");
  if (error || owner !== true) {
    notFound();
  }

  // The session in use, so the screen does not offer to sign it out, and the
  // owner's own account, which has no block button.
  const { data } = await supabase.auth.getClaims();

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6 pb-10">
      <ScreenHeader
        title="Connexions"
        description="Les sessions ouvertes de tous les comptes, et de quoi les fermer ou bloquer un compte."
        backHref="/admin"
        backLabel="← Administration"
      />

      <ConnectionsScreen
        ownerId={data?.claims.sub ?? ""}
        currentSessionId={data?.claims.session_id ?? null}
      />
    </main>
  );
}
