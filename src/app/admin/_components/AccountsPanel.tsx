"use client";

import { useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { useConfirm } from "@/components/use-confirm";
import {
  type Account,
  mayGiveRole,
  type Role,
  type RoleId,
  type UserId,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { AccountCardList } from "./AccountCardList";

/**
 * The « Comptes » tab: who can sign in, what each of them wears, and — for
 * whoever may hand a role out — the means to change that.
 *
 * It keeps its own confirmation and its own error line rather than borrowing
 * the manager's: taking rights back from somebody is the one move on this
 * screen that touches a person, and it reads better answered where it is made.
 */
export function AccountsPanel({
  accounts,
  roles,
  mine,
  loading,
  mayAssign,
  warningFor,
  onAssign,
  onUnassign,
}: Readonly<{
  accounts: Account[];
  roles: Role[];
  /** The permissions of the signed-in account: it gives no role beyond them. */
  mine: string[];
  loading: boolean;
  /** `roles.assign`. Without it the whole tab is read-only. */
  mayAssign: boolean;
  /** What to say before taking a role back that could not be given again. */
  warningFor: (account: Account, role: Role) => string | undefined;
  onAssign: (userId: UserId, roleId: RoleId) => Promise<void>;
  onUnassign: (userId: UserId, roleId: RoleId) => Promise<void>;
}>) {
  const [error, setError] = useState<string | null>(null);
  const { requestConfirm, confirmDialog } = useConfirm();
  // Administrator roles are left out: the picker never lists them, so there is
  // no greyed line to explain.
  const outOfReach = roles.filter(
    role => !role.isAdmin && !mayGiveRole(role, mine),
  );

  async function hand(account: Account, roleId: RoleId) {
    setError(null);

    try {
      await onAssign(account.userId, roleId);
    } catch (cause) {
      reportError(cause, "role-assign");
      setError("Attribution impossible. Réessaie.");
    }
  }

  async function takeBack(account: Account, role: Role) {
    setError(null);

    try {
      await onUnassign(account.userId, role.id);
    } catch (cause) {
      reportError(cause, "role-unassign");
      setError("Retrait impossible. Réessaie.");
    }
  }

  // Confirmed, unlike handing one over: this is the rights somebody was using
  // a minute ago, and a mistap should not be what takes them away.
  function confirmUnassign(account: Account, role: Role) {
    requestConfirm({
      message: `Retirer le rôle « ${role.label} » à ${account.email} ?`,
      confirmLabel: "Retirer",
      warning: warningFor(account, role),
      onConfirm: () => takeBack(account, role),
    });
  }

  return (
    <>
      <ErrorText message={error} />

      {/* Said once above the list, not on every card. */}
      {mayAssign && outOfReach.length > 0 ? (
        <p className="pb-3 text-sm text-zinc-500 dark:text-zinc-400">
          Tu ne peux attribuer qu&apos;un rôle dont tu as toutes les permissions
          : les autres sont grisés dans la liste.
        </p>
      ) : null}

      <ListState
        loading={loading}
        empty={accounts.length === 0}
        emptyLabel={<>Aucun compte visible.</>}
      >
        <AccountCardList
          accounts={accounts}
          roles={roles}
          outOfReach={outOfReach}
          onAssign={mayAssign ? hand : undefined}
          onUnassign={mayAssign ? confirmUnassign : undefined}
        />
      </ListState>

      {confirmDialog}
    </>
  );
}
