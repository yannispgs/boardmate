import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ScreenHeader } from "@/components/ScreenHeader";
import { createClient } from "@/lib/supabase/server";
import { IncidentDetailScreen } from "../_components/IncidentDetailScreen";

export const metadata: Metadata = {
  title: "Incident — Boardmate",
};

/**
 * One incident — the page the alert e-mail links to. The owner's alone, like
 * the list (the proxy's 404 covers it). A malformed id is a 404 too; an
 * unknown one is said on the page.
 */
export default async function AdminIncidentPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) {
    notFound();
  }

  const supabase = await createClient();
  const { data: owner, error } = await supabase.rpc("is_owner");
  if (error || owner !== true) {
    notFound();
  }

  // The owner's own account, which has no block button.
  const { data } = await supabase.auth.getClaims();

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6 pb-10">
      <ScreenHeader
        title="Incident"
        description="Ce qui s'est passé, et ce que le compte a fait autour."
        backHref="/admin/incidents"
        backLabel="← Incidents"
      />

      <IncidentDetailScreen id={Number(id)} ownerId={data?.claims.sub ?? ""} />
    </main>
  );
}
