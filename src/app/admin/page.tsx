import type { Metadata } from "next";

import { ScreenHeader } from "@/components/ScreenHeader";
import { getCurrentUser } from "@/lib/auth/session";
import type { UserId } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";
import { AccessManager } from "./_components/AccessManager";
import { accessTabFromParam } from "./_components/access-tab";

export const metadata: Metadata = {
  title: "Administration — Boardmate",
};

/**
 * `?onglet=<tab>` opens the screen straight on that tab — how a simulated view
 * hands back to the Rôles tab it was started from. The tab stays subject to the
 * account's rights: without `roles.read` it falls back to the catalogue.
 */
export default async function AdminPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ onglet?: string }>;
}>) {
  const { onglet } = await searchParams;
  // The owner's screens are linked for the owner only. A courtesy, not the
  // gate: each of those screens and its SQL functions check again.
  const supabase = await createClient();
  const [{ data: isOwner }, user] = await Promise.all([
    supabase.rpc("is_owner"),
    getCurrentUser(),
  ]);

  return (
    <main className="mx-auto flex h-screen-nav w-full max-w-2xl flex-col px-6">
      <ScreenHeader
        title="Administration"
        description="Les permissions que l'application sait faire respecter, et les rôles qui les distribuent."
      />

      <AccessManager
        initialTab={accessTabFromParam(onglet)}
        isOwner={isOwner === true}
        me={(user?.id as UserId | undefined) ?? null}
      />
    </main>
  );
}
