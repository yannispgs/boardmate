"use client";

import { useCallback, useState } from "react";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { cardClass } from "@/components/ui";
import type { HeldRole } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { useReload } from "@/lib/hooks/use-reload";
import { getAccountRepository } from "@/lib/repositories";

/** The roles the account really holds (never the one an admin simulates). */
export function RolesSection() {
  const [roles, setRoles] = useState<HeldRole[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useReload(
    useCallback(async live => {
      try {
        const held = await getAccountRepository().heldRoles();

        if (live()) {
          setRoles(held);
          setError(null);
        }
      } catch (cause) {
        reportError(cause, "held-roles");
        if (live()) {
          setRoles(current => current ?? []);
          setError("Impossible de lire tes rôles.");
        }
      }
    }, []),
  );

  return (
    <>
      <LoadError message={error} onRetry={reload} />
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
