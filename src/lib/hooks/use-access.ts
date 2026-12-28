"use client";

import { useCallback, useState } from "react";

import type { Account, Permission, Role, RoleId, UserId } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { getAccessRepository } from "@/lib/repositories";
import { useReload } from "./use-reload";

interface UseAccess {
  permissions: Permission[];
  roles: Role[];
  /** The accounts a role may be handed to; empty without `roles.read`. */
  accounts: Account[];
  /** The permissions of the signed-in account. */
  mine: string[];
  /** The roles it is looking through, or `null` outside a simulated view. */
  simulatedRoleIds: RoleId[] | null;
  loading: boolean;
  error: string | null;
  /** Reads everything again: what « Réessayer » calls. */
  reload: () => Promise<void>;
  createRole: (
    label: string,
    description: string | null,
    permissionKeys: string[],
  ) => Promise<void>;
  /**
   * `role` is the role as the person saving it was shown it: what it holds
   * there is what the save counts on, and `RoleChangedError` says it no longer
   * does.
   */
  saveRole: (
    role: Role,
    label: string,
    description: string | null,
    permissionKeys: string[],
  ) => Promise<void>;
  removeRole: (role: Role) => Promise<void>;
  assignRole: (userId: UserId, roleId: RoleId) => Promise<void>;
  unassignRole: (userId: UserId, roleId: RoleId) => Promise<void>;
}

/**
 * Loads the whole access model in one go: the catalogue, the roles, the
 * accounts that wear them, what the signed-in account itself holds, and the
 * simulated view it may be held through. The screen needs all of it to say
 * anything useful — a grid with no roles and a grid the reader may not see are
 * different situations, and only `mine` tells them apart.
 */
export function useAccess(): UseAccess {
  const repo = getAccessRepository();
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [mine, setMine] = useState<string[]>([]);
  const [simulatedRoleIds, setSimulatedRoleIds] = useState<RoleId[] | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Nothing pushes a change to this screen, so an answer older than the last
  // change would stay on it: only the last read counts.
  const refresh = useReload(
    useCallback(
      async live => {
        try {
          const [catalogue, list, people, own, simulation] = await Promise.all([
            repo.listPermissions(),
            repo.listRoles(),
            repo.listAccounts(),
            repo.myPermissions(),
            repo.currentRoleSimulation(),
          ]);

          if (live()) {
            setPermissions(catalogue);
            setRoles(list);
            setAccounts(people);
            setMine(own);
            setSimulatedRoleIds(simulation?.roleIds ?? null);
            setError(null);
            setLoading(false);
          }
        } catch (cause) {
          reportError(cause, "access-load");
          if (live()) {
            setError("Impossible de charger les rôles et permissions.");
            setLoading(false);
          }
        }
      },
      [repo],
    ),
  );

  // Every mutation reloads the whole model instead of patching the list. Three
  // small selects buy the truth: the roles come back in the database's order,
  // the assignment counts are the ones the delete guard will read, and a
  // permission the database refused is simply not there.
  //
  // After a failure too: what was refused was most likely offered by a list
  // gone stale — a right lost, a role made richer since — and trying again from
  // the same list would only be refused again.
  const thenRefresh = useCallback(
    async (write: () => Promise<unknown>) => {
      try {
        await write();
      } finally {
        await refresh();
      }
    },
    [refresh],
  );

  const createRole = useCallback(
    (label: string, description: string | null, permissionKeys: string[]) =>
      thenRefresh(() => repo.createRole(label, description, permissionKeys)),
    [repo, thenRefresh],
  );

  const saveRole = useCallback(
    (
      role: Role,
      label: string,
      description: string | null,
      permissionKeys: string[],
    ) =>
      thenRefresh(async () => {
        // An administrator role grants everything by being one; it has no links
        // to rewrite, and writing an empty list would read as taking rights
        // away.
        if (role.isAdmin) {
          await repo.updateRoleIdentity(role.id, label, description);

          return;
        }

        const renamed =
          label !== role.label || description !== role.description;

        await repo.setRolePermissions(
          role.id,
          permissionKeys,
          role.permissionKeys,
          renamed ? { label, description } : undefined,
        );
      }),
    [repo, thenRefresh],
  );

  const removeRole = useCallback(
    (role: Role) => thenRefresh(() => repo.deleteRole(role.id)),
    [repo, thenRefresh],
  );

  const assignRole = useCallback(
    (userId: UserId, roleId: RoleId) =>
      thenRefresh(() => repo.assignRole(userId, roleId)),
    [repo, thenRefresh],
  );

  const unassignRole = useCallback(
    (userId: UserId, roleId: RoleId) =>
      thenRefresh(() => repo.unassignRole(userId, roleId)),
    [repo, thenRefresh],
  );

  return {
    permissions,
    roles,
    accounts,
    mine,
    simulatedRoleIds,
    loading,
    error,
    reload: refresh,
    createRole,
    saveRole,
    removeRole,
    assignRole,
    unassignRole,
  };
}
