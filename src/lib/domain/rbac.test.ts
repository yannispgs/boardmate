import { describe, expect, it } from "vitest";

import type {
  AccessModel,
  Account,
  Permission,
  Role,
  RoleId,
  RoleSimulation,
  UserId,
} from "./index";
import {
  accountRoles,
  assignableRoles,
  formatSecondsLeft,
  groupBySection,
  heldPermissions,
  lostForGood,
  mayDeleteRole,
  mayGiveRole,
  mayTickPermission,
  permissionDiff,
  RoleChangedError,
  roleDeleteBlocker,
  roleGrants,
  roleKeyFrom,
  roleRemovalBlocker,
  saveRefusal,
  simulatableRoles,
  simulationSecondsLeft,
  takeBackWarning,
  tickingLimit,
} from "./rbac";

function permission(
  key: string,
  section: string,
  sortOrder: number,
): Permission {
  return {
    key,
    section,
    action: "read",
    label: key,
    billable: false,
    sortOrder,
  };
}

function role(overrides: Partial<Role> = {}): Role {
  return {
    id: "role-1" as RoleId,
    key: "reader",
    label: "Lecteur",
    description: null,
    isAdmin: false,
    isSystem: false,
    permissionKeys: [],
    assignedCount: 0,
    ...overrides,
  };
}

function account(roleIds: RoleId[]): Account {
  return {
    userId: "user-1" as UserId,
    email: "joueur@example.com",
    lastSignInAt: null,
    createdAt: "2026-08-14T10:00:00.000Z",
    roleIds,
  };
}

describe("groupBySection", () => {
  it("groups by section, in sort order", () => {
    const sections = groupBySection([
      permission("games.read", "Parties", 50),
      permission("boardgames.read", "Jeux", 11),
      permission("boardgames.create", "Jeux", 10),
    ]);

    expect(sections.map(s => s.name)).toEqual(["Jeux", "Parties"]);
    expect(sections[0].permissions.map(p => p.key)).toEqual([
      "boardgames.create",
      "boardgames.read",
    ]);
  });

  it("opens a new section when the same name comes back later", () => {
    // Sections are read off consecutive runs, so a catalogue whose sort order
    // interleaves them says so rather than quietly merging the halves.
    const sections = groupBySection([
      permission("a", "Jeux", 10),
      permission("b", "Parties", 20),
      permission("c", "Jeux", 30),
    ]);

    expect(sections.map(s => s.name)).toEqual(["Jeux", "Parties", "Jeux"]);
  });

  it("returns nothing for an empty catalogue", () => {
    expect(groupBySection([])).toEqual([]);
  });

  it("leaves the input untouched", () => {
    const catalogue = [
      permission("b", "Jeux", 20),
      permission("a", "Jeux", 10),
    ];
    groupBySection(catalogue);

    expect(catalogue.map(p => p.key)).toEqual(["b", "a"]);
  });
});

describe("roleGrants", () => {
  it("grants what the role lists", () => {
    const reader = role({ permissionKeys: ["faq.read"] });

    expect(roleGrants(reader, "faq.read")).toBe(true);
    expect(roleGrants(reader, "faq.update")).toBe(false);
  });

  it("grants everything to an administrator role, listed or not", () => {
    const admin = role({ isAdmin: true, permissionKeys: [] });

    expect(roleGrants(admin, "anything.at.all")).toBe(true);
  });
});

describe("mayTickPermission", () => {
  const reader = role({ permissionKeys: ["faq.read"] });

  const composer = ["roles.update", "games.read"];

  it("offers what one holds, on a new role as on an existing one", () => {
    expect(mayTickPermission("games.read", null, composer)).toBe(true);
    expect(mayTickPermission("games.read", reader, composer)).toBe(true);
  });

  it("offers nothing to whoever creates roles but composes none", () => {
    expect(
      mayTickPermission("games.read", null, ["roles.create", "games.read"]),
    ).toBe(false);
  });

  it("withholds what one does not hold", () => {
    expect(mayTickPermission("faq.read", null, composer)).toBe(false);
    expect(mayTickPermission("games.read", reader, [])).toBe(false);
  });

  it("leaves alone what the role already has", () => {
    expect(mayTickPermission("faq.read", reader, [])).toBe(true);
  });
});

describe("mayGiveRole", () => {
  const keeper = role({ permissionKeys: ["faq.read", "faq.update"] });

  it("asks for every permission of the role", () => {
    expect(mayGiveRole(keeper, ["faq.read", "faq.update", "games.read"])).toBe(
      true,
    );
    expect(mayGiveRole(keeper, ["faq.read"])).toBe(false);
  });

  it("lets anybody give a role that holds nothing", () => {
    expect(mayGiveRole(role(), [])).toBe(true);
  });

  it("never gives an administrator role, though it lists nothing", () => {
    expect(mayGiveRole(role({ isAdmin: true }), ["faq.read"])).toBe(false);
  });
});

describe("roleKeyFrom", () => {
  it("files a name under a plain lowercase handle", () => {
    expect(roleKeyFrom("Gestionnaire de la ludothèque")).toBe(
      "gestionnaire-de-la-ludotheque",
    );
  });

  it("collapses punctuation and trims the dashes it leaves", () => {
    expect(roleKeyFrom("  Maître  du   jeu ! ")).toBe("maitre-du-jeu");
  });

  it("comes back empty when there is nothing to file it under", () => {
    // The screen refuses to save such a name; the key would be the empty string
    // for every one of them, and `roles.key` is unique.
    expect(roleKeyFrom("🎲 🎲")).toBe("");
  });
});

describe("roleDeleteBlocker", () => {
  it("lets an unassigned role go", () => {
    expect(roleDeleteBlocker(role())).toBeNull();
  });

  it("holds on to a role somebody wears, and counts them", () => {
    expect(roleDeleteBlocker(role({ assignedCount: 1 }))).toContain("1 compte");
    expect(roleDeleteBlocker(role({ assignedCount: 3 }))).toContain(
      "3 comptes",
    );
  });
});

describe("mayDeleteRole", () => {
  it("lets an ordinary role be deleted, worn or not", () => {
    expect(mayDeleteRole(role())).toBe(true);
    expect(mayDeleteRole(role({ assignedCount: 3 }))).toBe(true);
  });

  it("keeps the roles the application provides out of reach", () => {
    expect(mayDeleteRole(role({ isSystem: true }))).toBe(false);
    expect(mayDeleteRole(role({ isAdmin: true }))).toBe(false);
  });
});

describe("accountRoles", () => {
  const admin = role({ id: "role-admin" as RoleId, isAdmin: true });
  const reader = role({ id: "role-reader" as RoleId });
  const writer = role({ id: "role-writer" as RoleId });

  it("keeps the roles it wears, in the list's own order", () => {
    const worn = accountRoles(
      account(["role-writer", "role-admin"] as RoleId[]),
      [admin, reader, writer],
    );

    expect(worn).toEqual([admin, writer]);
  });

  it("says nothing for an account with no role", () => {
    expect(accountRoles(account([]), [admin, reader])).toEqual([]);
  });
});

describe("assignableRoles", () => {
  const admin = role({ id: "role-admin" as RoleId, isAdmin: true });
  const reader = role({ id: "role-reader" as RoleId });
  const writer = role({ id: "role-writer" as RoleId });

  it("offers what is neither worn nor administrator", () => {
    const offerable = assignableRoles(account(["role-reader"] as RoleId[]), [
      admin,
      reader,
      writer,
    ]);

    expect(offerable).toEqual([writer]);
  });

  it("never offers an administrator role, even to an account without one", () => {
    expect(assignableRoles(account([]), [admin])).toEqual([]);
  });
});

describe("roleRemovalBlocker", () => {
  it("lets an ordinary role be taken back", () => {
    expect(roleRemovalBlocker(role())).toBeNull();
  });

  it("sends an administrator role back to the database", () => {
    expect(roleRemovalBlocker(role({ isAdmin: true }))).toContain(
      "base de données",
    );
  });
});

describe("permissionDiff", () => {
  const catalogue = [
    permission("games.read", "Parties", 50),
    permission("boardgames.read", "Jeux", 11),
    permission("boardgames.create", "Jeux", 10),
  ];

  it("names what is gained and what is lost, in catalogue order", () => {
    const diff = permissionDiff(
      ["games.read", "boardgames.read"],
      ["boardgames.create", "boardgames.read"],
      catalogue,
    );

    expect(diff.added).toEqual(["boardgames.create"]);
    expect(diff.removed).toEqual(["games.read"]);
  });

  it("reads a brand new role as pure gain", () => {
    const diff = permissionDiff(
      [],
      ["games.read", "boardgames.create"],
      catalogue,
    );

    expect(diff.added).toEqual(["boardgames.create", "games.read"]);
    expect(diff.removed).toEqual([]);
  });

  it("says nothing changed when nothing did", () => {
    const diff = permissionDiff(["games.read"], ["games.read"], catalogue);

    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);
  });

  it("ignores a key the catalogue no longer carries", () => {
    // A permission dropped by a migration can still sit in `role_permissions`
    // for an instant; the recap must not claim a right nobody can name.
    const diff = permissionDiff(["retired.key"], [], catalogue);

    expect(diff.removed).toEqual([]);
  });
});

describe("simulatableRoles", () => {
  it("keeps the ordinary roles", () => {
    const reader = role({ id: "r1" as RoleId, label: "Joueur" });
    const editor = role({ id: "r2" as RoleId, label: "Gestionnaire" });

    expect(simulatableRoles([reader, editor])).toEqual([reader, editor]);
  });

  it("drops an administrator role", () => {
    // It grants by carrying a flag rather than by listing rights, and a
    // simulation reads listed rights only — offering it would empty the app.
    const reader = role({ id: "r1" as RoleId });
    const admin = role({ id: "r2" as RoleId, isAdmin: true });

    expect(simulatableRoles([reader, admin])).toEqual([reader]);
  });

  it("answers nothing when every role is an administrator one", () => {
    expect(simulatableRoles([role({ isAdmin: true })])).toEqual([]);
  });
});

describe("simulationSecondsLeft", () => {
  const now = Date.parse("2026-09-12T10:00:00Z");

  function simulation(expiresAt: string): RoleSimulation {
    return {
      roleIds: ["r1" as RoleId],
      roleLabels: ["Joueur"],
      startedAt: "2026-09-12T09:55:00Z",
      expiresAt,
    };
  }

  it("counts the whole seconds that remain", () => {
    expect(simulationSecondsLeft(simulation("2026-09-12T10:05:00Z"), now)).toBe(
      300,
    );
  });

  it("floors a fraction of a second rather than rounding it up", () => {
    // 12.9 s left must read as 12, never as 13: the countdown may say less
    // time than there is, never more.
    expect(
      simulationSecondsLeft(simulation("2026-09-12T10:00:12.900Z"), now),
    ).toBe(12);
  });

  it("reads an expiry that has just passed as zero", () => {
    expect(simulationSecondsLeft(simulation("2026-09-12T09:59:59Z"), now)).toBe(
      0,
    );
  });

  it("reads the expiry instant itself as zero", () => {
    expect(simulationSecondsLeft(simulation("2026-09-12T10:00:00Z"), now)).toBe(
      0,
    );
  });
});

describe("formatSecondsLeft", () => {
  it("prints minutes and seconds", () => {
    expect(formatSecondsLeft(754)).toBe("12:34");
  });

  it("pads the seconds so the line never jumps a character", () => {
    expect(formatSecondsLeft(65)).toBe("1:05");
  });

  it("prints a countdown under a minute without a leading minute pad", () => {
    expect(formatSecondsLeft(9)).toBe("0:09");
  });

  it("prints zero", () => {
    expect(formatSecondsLeft(0)).toBe("0:00");
  });
});

describe("tickingLimit", () => {
  const catalogue = [
    permission("faq.read", "FAQ", 1),
    permission("roles.update", "Rôles", 2),
    { ...permission("ai.use", "IA", 3), billable: true },
  ];

  it("says nothing when every box is within reach, billable ones aside", () => {
    expect(
      tickingLimit(
        null,
        ["faq.read", "roles.create", "roles.update"],
        catalogue,
      ),
    ).toBeNull();
  });

  it("says why some boxes are greyed", () => {
    expect(tickingLimit(role(), ["roles.update"], catalogue)).toMatch(
      /que des permissions que tu as toi-même/,
    );
  });

  it("lets a role be created empty without the right to fill it", () => {
    expect(tickingLimit(null, ["faq.read", "roles.create"], catalogue)).toMatch(
      /^Tu peux créer ce rôle/,
    );
  });

  it("announces the refusal on an existing role instead", () => {
    expect(tickingLimit(role(), ["faq.read"], catalogue)).toMatch(
      /tes changements seront refusés/,
    );
  });

  it("announces the refusal of a new role without the right to create", () => {
    expect(tickingLimit(null, ["roles.update"], catalogue)).toMatch(
      /ce rôle sera refusé/,
    );
  });
});

describe("saveRefusal", () => {
  const refused = new Error("refusée");

  it("offers another try to whoever still has the right", () => {
    expect(saveRefusal(null, ["roles.create"], refused)).toMatch(
      /créé.*réessaie/,
    );
    expect(saveRefusal(role(), ["roles.update"], refused)).toMatch(
      /pas été enregistré.*réessaie/,
    );
  });

  it("names the missing right instead when trying again is no use", () => {
    expect(saveRefusal(null, ["roles.update"], refused)).toMatch(
      /n'as plus la permission « Créer un rôle »/,
    );
    expect(saveRefusal(role(), ["roles.create"], refused)).toMatch(
      /n'as plus la permission « Modifier les permissions d'un rôle »/,
    );
  });

  it("asks for the boxes to be read again when the role has changed", () => {
    const changed = new RoleChangedError();

    expect(saveRefusal(role(), ["roles.update"], changed)).toMatch(
      /a changé entre-temps.*rien n'a été enregistré.*Revois les cases/,
    );
    // Reading them again is no use to whoever lost the right meanwhile.
    expect(saveRefusal(role(), [], changed)).toMatch(/n'as plus la permission/);
  });
});

describe("what is left after a change", () => {
  const me = "user-1" as UserId;
  const catalogue = [
    "faq.create",
    "roles.assign",
    "roles.read",
    "roles.update",
  ].map((key, index) => permission(key, "Tout", index));
  const steward = role({
    id: "steward" as RoleId,
    permissionKeys: ["roles.assign", "roles.read", "roles.update"],
  });
  const writer = role({
    id: "writer" as RoleId,
    permissionKeys: ["faq.create"],
  });
  const empty = role({ id: "empty" as RoleId });
  const admin = role({ id: "admin" as RoleId, isAdmin: true });
  const other: Account = {
    ...account([writer.id]),
    userId: "user-2" as UserId,
  };

  /** The signed-in account wearing these roles, next to another account. */
  function wearing(
    worn: Role[],
    overrides: Partial<AccessModel> = {},
  ): AccessModel {
    return {
      me,
      permissions: catalogue,
      roles: [steward, writer, empty, admin],
      accounts: [account(worn.map(one => one.id)), other],
      simulatedRoleIds: null,
      ...overrides,
    };
  }

  /** The same model, `changed` standing for the role it shares its id with. */
  function withRole(model: AccessModel, changed: Role): AccessModel {
    return {
      ...model,
      roles: model.roles.map(one => (one.id === changed.id ? changed : one)),
    };
  }

  describe("heldPermissions", () => {
    it("adds up what the worn roles grant", () => {
      expect(heldPermissions(wearing([writer]))).toEqual(["faq.create"]);
      expect(heldPermissions(wearing([writer, steward]))).toHaveLength(4);
    });

    it("gives an administrator the whole catalogue", () => {
      expect(heldPermissions(wearing([admin]))).toHaveLength(4);
    });

    it("holds nothing for whoever is not signed in", () => {
      expect(heldPermissions(wearing([admin], { me: null }))).toEqual([]);
    });

    it("narrows to what the simulated roles list, and to what is held", () => {
      expect(
        heldPermissions(wearing([admin], { simulatedRoleIds: [writer.id] })),
      ).toEqual(["faq.create"]);
      expect(
        heldPermissions(wearing([writer], { simulatedRoleIds: [steward.id] })),
      ).toEqual([]);
    });

    it("reads nothing into a simulated administrator role", () => {
      expect(
        heldPermissions(wearing([admin], { simulatedRoleIds: [admin.id] })),
      ).toEqual([]);
    });
  });

  describe("takeBackWarning", () => {
    const own = account([]);

    it("warns when the role takes its own permissions away", () => {
      expect(takeBackWarning(wearing([steward, writer]), own, writer)).toMatch(
        /te le rendre toi-même/,
      );
    });

    it("warns when the right to hand roles out goes with it", () => {
      const assigner = { ...writer, permissionKeys: ["roles.assign"] };
      const model = withRole(withRole(wearing([steward, writer]), assigner), {
        ...steward,
        permissionKeys: ["roles.read"],
      });

      expect(takeBackWarning(model, own, assigner)).toMatch(/toi-même/);
    });

    it("warns when the right to read the accounts goes with it", () => {
      const reader = { ...writer, permissionKeys: ["roles.read"] };
      const model = withRole(withRole(wearing([steward, writer]), reader), {
        ...steward,
        permissionKeys: ["roles.assign"],
      });

      expect(takeBackWarning(model, own, reader)).toMatch(/toi-même/);
    });

    it("stays quiet when another role still covers it", () => {
      const twin = { ...steward, id: empty.id };

      expect(
        takeBackWarning(withRole(wearing([steward, twin]), twin), own, twin),
      ).toBeUndefined();
      expect(
        takeBackWarning(wearing([steward, empty]), own, empty),
      ).toBeUndefined();
    });

    it("stays quiet for an administrator, who keeps everything", () => {
      expect(
        takeBackWarning(wearing([admin, writer]), own, writer),
      ).toBeUndefined();
    });

    it("judges a simulated view on the simulated rights", () => {
      const simulated = { simulatedRoleIds: [steward.id] };

      expect(
        takeBackWarning(wearing([admin, writer], simulated), own, writer),
      ).toMatch(/toi-même/);
      expect(
        takeBackWarning(wearing([admin, steward], simulated), own, steward),
      ).toBeUndefined();
    });

    it("compares with the rights as they stand for somebody else", () => {
      expect(
        takeBackWarning(wearing([steward, writer]), other, writer),
      ).toBeUndefined();
      expect(takeBackWarning(wearing([steward]), other, writer)).toMatch(
        /le lui rendre/,
      );
    });
  });

  it("warns of nothing when the signed-in account could not be read", () => {
    const unread = wearing([admin, writer], { me: null });

    expect(takeBackWarning(unread, other, writer)).toBeUndefined();
    expect(lostForGood(unread, writer, [])).toEqual([]);
  });

  describe("lostForGood", () => {
    it("names a permission held through that role only", () => {
      expect(lostForGood(wearing([steward, writer]), writer, [])).toEqual([
        "faq.create",
      ]);
    });

    it("names all of them once the role can no longer be edited", () => {
      const both = {
        ...steward,
        permissionKeys: ["faq.create", "roles.read", "roles.update"],
      };
      const model = withRole(wearing([steward, writer]), both);

      // `faq.create` is still held through the other role, to no avail.
      expect(lostForGood(model, both, ["roles.read"])).toEqual([
        "faq.create",
        "roles.update",
      ]);
      expect(lostForGood(model, both, ["roles.update"])).toEqual([
        "faq.create",
        "roles.read",
      ]);
    });

    it("leaves out what can be put back", () => {
      expect(lostForGood(wearing([admin, writer]), writer, [])).toEqual([]);

      const twin = { ...empty, permissionKeys: ["faq.create"] };
      expect(
        lostForGood(
          withRole(wearing([steward, writer, twin]), twin),
          writer,
          [],
        ),
      ).toEqual([]);
    });

    it("names what one does not hold in a role one does not wear", () => {
      expect(lostForGood(wearing([steward]), writer, [])).toEqual([
        "faq.create",
      ]);
    });

    it("follows an edit of the very role being simulated", () => {
      const simulated = { simulatedRoleIds: [steward.id, writer.id] };

      expect(lostForGood(wearing([admin], simulated), writer, [])).toEqual([
        "faq.create",
      ]);
    });

    it("has nothing to say about a role being created", () => {
      expect(lostForGood(wearing([steward]), null, ["roles.read"])).toEqual([]);
    });
  });
});
