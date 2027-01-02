"use client";

import { useState } from "react";
import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { useConfirm } from "@/components/use-confirm";
import {
  type AccessModel,
  lostForGood,
  type Role,
  RoleChangedError,
  saveRefusal,
  takeBackWarning,
  type UserId,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { useAccess } from "@/lib/hooks/use-access";
import { forgetDrafts } from "@/lib/hooks/use-form-draft";
import { roleForm } from "@/lib/ui/role-draft";
import type { AccessTab } from "./AccessTabs";
import { AccessTabs } from "./AccessTabs";
import { AccountsPanel } from "./AccountsPanel";
import { AuditHistoryLink } from "./AuditHistoryLink";
import { NewRoleButton } from "./NewRoleButton";
import { NoRolesNotice } from "./NoRolesNotice";
import { OwnerLinks } from "./OwnerLinks";
import { PermissionCardList } from "./PermissionCardList";
import { RoleEditor } from "./RoleEditor";
import { RolesPanel } from "./RolesPanel";

/** The role being written: an existing one, or `"new"` for one being created. */
type Editing = Role | "new";

/**
 * The existing role being edited, or `null` when there is none. Taken from the
 * list as last read, not as it was when the editor opened: a refused save
 * re-reads it, and what is left to save is counted from there.
 */
function editedRole(
  editing: Editing | null,
  roles: readonly Role[],
): Role | null {
  if (editing === null || editing === "new") {
    return null;
  }

  return roles.find(role => role.id === editing.id) ?? editing;
}

/** A role somebody else changed is an answer, not a fault to look into. */
function reportSaveError(cause: unknown) {
  if (!(cause instanceof RoleChangedError)) {
    reportError(cause, "role-save");
  }
}

/**
 * The access model, read from three angles: the permission catalogue, the roles
 * that bundle it, and the accounts that wear them — and, for whoever holds the
 * rights to it, composing a role and handing it over right there.
 */
export function AccessManager({
  initialTab,
  isOwner = false,
  me,
}: Readonly<{
  initialTab: AccessTab;
  /** The owner's screens (Connexions) are linked from here, for the owner. */
  isOwner?: boolean;
  /** The signed-in account: what it takes off itself, it may not get back. */
  me: UserId | null;
}>) {
  const {
    permissions,
    roles,
    accounts,
    mine,
    simulatedRoleIds,
    loading,
    error,
    reload,
    createRole,
    saveRole,
    removeRole,
    assignRole,
    unassignRole,
  } = useAccess();
  const [tab, setTab] = useState<AccessTab>(initialTab);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  // Two error slots, because they are read in two places: what the editor did
  // wrong belongs under the editor, what a tap on the list did wrong above it.
  const [saveError, setSaveError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { requestConfirm, confirmDialog } = useConfirm();

  // The lists come back empty rather than failing when the account lacks the
  // right — RLS filters, it does not shout. Saying so beats an empty screen
  // that looks like a bug.
  const mayReadRoles = mine.includes("roles.read");
  // Drawn only once the answer is known, and only when it is yes: offering two
  // tabs that lead to lists RLS returns empty is worse than not offering them.
  // While the permissions are still loading they stay up, so the ordinary case
  // — an account that does hold the right — never sees the bar move.
  const mayReadRestrictedTabs = loading || mayReadRoles;
  // The two tabs are not drawn at all, so nothing can be looking at them. This
  // keeps that true rather than trusting it: whatever `tab` holds, without the
  // right the only readable angle is the catalogue.
  const shown: AccessTab = mayReadRestrictedTabs ? tab : "permissions";
  // The buttons follow the permissions the account actually holds, so a control
  // is never offered for a write the database is about to refuse.
  const mayCreate = mine.includes("roles.create");
  const mayUpdate = mine.includes("roles.update");
  const mayDelete = mine.includes("roles.delete");
  const mayAssign = mine.includes("roles.assign");
  const mayReadAudit = mine.includes("audit.read");

  const edited = editedRole(editing, roles);
  const takenKeys = roles
    .filter(role => role.id !== edited?.id)
    .map(role => role.key);

  const model: AccessModel = {
    me,
    permissions,
    roles,
    accounts,
    simulatedRoleIds,
  };

  function open(next: Editing) {
    setSaveError(null);
    setActionError(null);
    setEditing(next);
  }

  // Runs as it was when the recap opened, so `edited` is the role that recap
  // compared the boxes with — even if the list was read again since. That is
  // what the database checks: what it changes is what was announced.
  async function save(
    label: string,
    description: string | null,
    permissionKeys: string[],
  ) {
    setSaveError(null);
    setSaving(true);

    try {
      if (edited === null) {
        await createRole(label, description, permissionKeys);
      } else {
        await saveRole(edited, label, description, permissionKeys);
      }

      forgetDrafts(roleForm(edited?.id ?? null));

      setEditing(null);
    } catch (cause) {
      reportSaveError(cause);
      setSaveError(cause);
    } finally {
      setSaving(false);
    }
  }

  async function remove(role: Role) {
    setActionError(null);

    try {
      await removeRole(role);
    } catch (cause) {
      reportError(cause, "role-delete");
      setActionError("Suppression impossible. Réessaie.");
    }
  }

  function confirmDelete(role: Role) {
    requestConfirm({
      message: `Supprimer le rôle « ${role.label} » ?`,
      confirmLabel: "Supprimer",
      onConfirm: () => remove(role),
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 pb-10">
      <OwnerLinks shown={isOwner} />
      <AuditHistoryLink shown={mayReadAudit} />

      {mayReadRestrictedTabs ? (
        <AccessTabs shown={shown} onSelect={setTab} />
      ) : null}

      <LoadError message={error} onRetry={reload} />
      <ErrorText message={actionError} />

      <NoRolesNotice shown={!loading && !mayReadRoles} />

      <NewRoleButton
        shown={shown === "roles" && mayCreate}
        onClick={() => open("new")}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown === "permissions" ? (
          <ListState
            loading={loading}
            empty={permissions.length === 0}
            emptyLabel={<>Aucune permission.</>}
          >
            <PermissionCardList permissions={permissions} />
          </ListState>
        ) : null}

        {shown === "roles" ? (
          <RolesPanel
            roles={roles}
            permissions={permissions}
            loading={loading}
            maySimulate={mayReadRoles}
            onEdit={mayUpdate ? open : undefined}
            onDelete={mayDelete ? confirmDelete : undefined}
          />
        ) : null}

        {shown === "accounts" ? (
          <AccountsPanel
            accounts={accounts}
            roles={roles}
            mine={mine}
            loading={loading}
            mayAssign={mayAssign}
            warningFor={(account, role) =>
              takeBackWarning(model, account, role)
            }
            onAssign={assignRole}
            onUnassign={unassignRole}
          />
        ) : null}
      </div>

      {editing === null ? null : (
        <RoleEditor
          role={edited}
          permissions={permissions}
          mine={mine}
          lostWith={ticked => lostForGood(model, edited, ticked)}
          takenKeys={takenKeys}
          saving={saving}
          // Worded from the rights as re-read after the refusal.
          error={saveError ? saveRefusal(edited, mine, saveError) : null}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}

      {confirmDialog}
    </div>
  );
}
