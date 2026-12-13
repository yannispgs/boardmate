"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { ChevronRightIcon, FlagIcon, ShieldIcon } from "@/components/icons";

/**
 * The ways into Administration › Connexions and › Incidents. Drawn for the
 * owner only: the screens behind them answer 404 to everyone else,
 * administrators included.
 */
export function OwnerLinks({ shown }: Readonly<{ shown: boolean }>) {
  if (!shown) {
    return null;
  }

  return (
    <>
      <OwnerLink href="/admin/connexions" icon={<ShieldIcon />}>
        Connexions
      </OwnerLink>
      <OwnerLink href="/admin/incidents" icon={<FlagIcon />}>
        Incidents
      </OwnerLink>
    </>
  );
}

function OwnerLink({
  href,
  icon,
  children,
}: Readonly<{ href: string; icon: ReactNode; children: ReactNode }>) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-4 py-3 text-sm font-medium transition hover:bg-black/5 dark:border-white/10 dark:bg-zinc-900 dark:hover:bg-white/5"
    >
      {icon}
      <span className="flex-1">{children}</span>
      <ChevronRightIcon />
    </Link>
  );
}
