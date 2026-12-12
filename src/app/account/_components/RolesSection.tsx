"use client";

import { useEffect, useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import type { HeldRole } from "@/lib/domain";
import { getAccountRepository } from "@/lib/repositories";

export const cardClass =
  "flex flex-col gap-2 rounded-xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-zinc-900";

/** The roles the account really holds (never the one an admin simulates). */
export function RolesSection() {
  const [roles, setRoles] = useState<HeldRole[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAccountRepository()
      .heldRoles()
      .then(setRoles)
      .catch(() => {
        setRoles([]);
        setError("Impossible de lire tes rôles.");
      });
  }, []);

  return (
    <>
      <ErrorText message={error} />
      <ListState
        loading={roles === null}
        empty={roles?.length === 0 && error === null}
        emptyLabel="Aucun rôle"
      >
        <ul className="flex flex-col gap-2">
          {roles?.map(role => (
            <li key={role.id} className={cardClass}>
              <span className="font-medium">{role.label}</span>
              {role.description ? (
                <span className="text-sm text-zinc-500 dark:text-zinc-400">
                  {role.description}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </ListState>
    </>
  );
}
