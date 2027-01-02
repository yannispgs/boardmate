/**
 * What the role editor keeps as a draft: the name, the description, and one
 * field per permission box, so that only the boxes touched are kept and one the
 * catalogue has dropped since is named.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { Permission, RoleId } from "@/lib/domain";
import type { DraftFields } from "@/lib/ui/form-draft";
import { z } from "@/lib/zod";

export interface RoleDraft {
  label: string;
  description: string;
  /** `permission:<key>`: whether its box is ticked. */
  [permission: string]: string | boolean;
}

const boxName = (key: string) => `permission:${key}`;

/** Which draft a role is written under: one being created has no id yet. */
export function roleForm(id: RoleId | null): string {
  return `role.${id ?? "new"}`;
}

export function roleDraftFields(
  permissions: readonly Permission[],
): DraftFields<RoleDraft> {
  const fields: DraftFields<RoleDraft> = {
    label: { label: "Nom du rôle", schema: z.string() },
    description: { label: "Description", schema: z.string() },
  };

  for (const permission of permissions) {
    fields[boxName(permission.key)] = {
      label: permission.label,
      schema: z.boolean(),
    };
  }

  return fields;
}

/** The value to keep for the editor as it stands. */
export function roleDraft(
  label: string,
  description: string,
  ticked: readonly string[],
  permissions: readonly Permission[],
): RoleDraft {
  const draft: RoleDraft = { label, description };

  for (const permission of permissions) {
    draft[boxName(permission.key)] = ticked.includes(permission.key);
  }

  return draft;
}

/**
 * The ticked keys a kept value amounts to. A key of `current` the catalogue
 * does not list has no box, and stays.
 */
export function draftedTicks(
  draft: RoleDraft,
  permissions: readonly Permission[],
  current: readonly string[],
): string[] {
  const listed = new Set(permissions.map(permission => permission.key));

  return [
    ...current.filter(key => !listed.has(key)),
    ...[...listed].filter(key => draft[boxName(key)] === true),
  ];
}
