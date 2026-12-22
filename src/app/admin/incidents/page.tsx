import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ScreenHeader } from "@/components/ScreenHeader";
import { createClient } from "@/lib/supabase/server";
import { IncidentsScreen } from "./_components/IncidentsScreen";

export const metadata: Metadata = {
  title: "Incidents — Boardmate",
};

/**
 * Administration › Incidents, the owner's alone. Anyone else gets a 404 — from
 * the proxy, with the right status; this `notFound()` is a second lock. The
 * database refuses them anyway (`BMOWN`).
 */
export default async function AdminIncidentsPage() {
  const supabase = await createClient();
  const { data: owner, error } = await supabase.rpc("is_owner");
  if (error || owner !== true) {
    notFound();
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6 pb-10">
      <ScreenHeader
        title="Incidents"
        description="Les connexions refusées ou inhabituelles, et ce qui a été fait."
        backHref="/admin"
        backLabel="← Administration"
      />

      <IncidentsScreen />
    </main>
  );
}
