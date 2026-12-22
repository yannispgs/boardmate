import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";
import { AccountScreen } from "./_components/AccountScreen";

export const metadata: Metadata = {
  title: "Mon compte — Boardmate",
};

export default async function AccountPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Mon compte</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Ton adresse, tes rôles, les appareils connectés et le journal du
          compte.
        </p>
      </header>

      <AccountScreen email={user?.email ?? ""} />
    </main>
  );
}
