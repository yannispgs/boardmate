import { describe, expect, it } from "vitest";

import type { Permission, RoleId } from "@/lib/domain";

import {
  draftedTicks,
  roleDraft,
  roleDraftFields,
  roleForm,
} from "./role-draft";

const permission = (key: string, label: string): Permission => ({
  key,
  label,
  section: "Jeux",
  action: "read",
  billable: false,
  sortOrder: 1,
});

const PERMISSIONS = [
  permission("games.read", "Voir les parties"),
  permission("games.create", "Lancer une partie"),
];

describe("role draft", () => {
  it("is written under the role's id, or « new » for one being created", () => {
    expect(roleForm("r-1" as RoleId)).toBe("role.r-1");
    expect(roleForm(null)).toBe("role.new");
  });

  it("has a field per box, named after its permission", () => {
    const fields = roleDraftFields(PERMISSIONS);

    expect(Object.keys(fields)).toEqual([
      "label",
      "description",
      "permission:games.read",
      "permission:games.create",
    ]);
    expect(fields["permission:games.create"].label).toBe("Lancer une partie");
  });

  it("keeps whether each box is ticked", () => {
    expect(roleDraft("Arbitre", "", ["games.create"], PERMISSIONS)).toEqual({
      label: "Arbitre",
      description: "",
      "permission:games.read": false,
      "permission:games.create": true,
    });
  });

  it("ticks what was kept, and leaves a key that has no box", () => {
    const draft = roleDraft("Arbitre", "", ["games.read"], PERMISSIONS);

    expect(
      draftedTicks(draft, PERMISSIONS, ["games.create", "ghost.read"]),
    ).toEqual(["ghost.read", "games.read"]);
  });
});
