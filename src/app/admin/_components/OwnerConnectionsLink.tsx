"use client";

import Link from "next/link";

import { ChevronRightIcon, ShieldIcon } from "@/components/icons";

/**
 * The way into Administration › Connexions. Drawn for the owner only: the
 * screen behind it answers 404 to everyone else, administrators included.
 */
export function OwnerConnectionsLink({ shown }: Readonly<{ shown: boolean }>) {
  if (!shown) {
    return null;
  }

  return (
    <Link
      href="/admin/connexions"
      className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-4 py-3 text-sm font-medium transition hover:bg-black/5 dark:border-white/10 dark:bg-zinc-900 dark:hover:bg-white/5"
    >
      <ShieldIcon />
      <span className="flex-1">Connexions</span>
      <ChevronRightIcon />
    </Link>
  );
}
