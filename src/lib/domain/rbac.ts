import type { RoleId, UserId } from "./ids";

/**
 * The four things one can do to a resource. They are deliberately the four SQL
 * commands, so a permission key drops straight into the matching RLS policy
 * with no translation step.
 */
export type PermissionAction = "create" | "read" | "update" | "delete";

/**
 * One tickable box of the grid. The catalogue is authored in migrations, never
 * from the app: a key only exists once the policy that honours it exists too.
 */
export interface Permission {
  /** `<section>.<action>`, e.g. `boardgames.update`. */
  key: string;
  /** The heading it appears under, in French — the owner's wording. */
  section: string;
  action: PermissionAction;
  label: string;
  /**
   * The feature behind it costs money per use. Such a permission may only be
   * attached to an administrator role, and the database refuses otherwise.
   */
  billable: boolean;
  sortOrder: number;
}

/** A named bundle of permissions, composed by the owner in the admin screen. */
export interface Role {
  id: RoleId;
  key: string;
  label: string;
  /**
   * What the role is for, in one sentence, shown under its name. `null` for the
   * roles composed before there was anywhere to write it.
   */
  description: string | null;
  /**
   * Holds every permission, present and future, without listing any of them.
   * Neither the flag nor an assignment of such a role can be undone from the
   * app — that goes through the database.
   */
  isAdmin: boolean;
  /** Shipped by a migration; the app may rename it, never delete it. */
  isSystem: boolean;
  /** Permission keys granted, empty for an admin role (it grants all of them). */
  permissionKeys: string[];
  /**
   * How many accounts wear it. Read to say why a deletion is refused before it
   * is attempted — the database refuses it too, but « 3 comptes » is an answer
   * and a failed click is not.
   */
  assignedCount: number;
}

/**
 * An account that can sign in, and the roles it wears. Identity only: the
 * authentication schema keeps everything else to itself.
 */
export interface Account {
  userId: UserId;
  email: string;
  /** ISO instant, or `null` for an account that has never opened a session. */
  lastSignInAt: string | null;
  createdAt: string;
  /** The roles it holds, whether or not the reader may see what they contain. */
  roleIds: RoleId[];
}

/** A section of the grid, with its permissions in the owner's order. */
export interface PermissionSection {
  name: string;
  permissions: Permission[];
}

/**
 * Group a flat catalogue into the sections the grid renders, preserving the
 * `sortOrder` the migration gave them — sections come out in the order of their
 * first permission, so the SQL file stays the single place the order is decided.
 */
export function groupBySection(permissions: Permission[]): PermissionSection[] {
  const sections: PermissionSection[] = [];

  for (const permission of [...permissions].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  )) {
    const current = sections.at(-1);

    if (current?.name === permission.section) {
      current.permissions.push(permission);
    } else {
      sections.push({ name: permission.section, permissions: [permission] });
    }
  }

  return sections;
}

/**
 * Does this role grant that permission? An admin role answers yes to
 * everything, exactly as `has_permission` does in the database — the screen must
 * not claim a narrower truth than the one being enforced.
 */
export function roleGrants(role: Role, permissionKey: string): boolean {
  return role.isAdmin || role.permissionKeys.includes(permissionKey);
}

/**
 * May this permission be ticked on this role by somebody holding `mine`? Only
 * when he may compose roles — creating one asks for it too, as soon as it holds
 * anything — and holds the permission himself. Or when the role already has it:
 * he may take it off and put it back before saving, since keeping it gives
 * nothing. The insert policy on `role_permissions` and `set_role_permissions`
 * are what actually decide.
 */
export function mayTickPermission(
  permissionKey: string,
  role: Role | null,
  mine: readonly string[],
): boolean {
  return (
    (mine.includes("roles.update") && mine.includes(permissionKey)) ||
    (role !== null && roleGrants(role, permissionKey))
  );
}

/**
 * May this role be given by somebody holding `mine`? Only when he holds
 * everything in it, himself included in who he gives it to. Restates
 * `can_give_role`, the function the insert policy on `user_roles` asks.
 */
export function mayGiveRole(role: Role, mine: readonly string[]): boolean {
  return !role.isAdmin && role.permissionKeys.every(key => mine.includes(key));
}

/**
 * Why the boxes of the role being written are not all there to tick, in the
 * words the screen shows, or `null` when they are. A billable permission is out
 * of reach whoever asks, and says so on its own line.
 *
 * Without `roles.update` the two cases part: a new role may still be created,
 * empty, whereas nothing in an existing one can be saved any more. Without
 * `roles.create`, a new one cannot be saved at all.
 */
export function tickingLimit(
  role: Role | null,
  mine: readonly string[],
  permissions: readonly Permission[],
): string | null {
  if (role === null && !mine.includes("roles.create")) {
    return "Tu n'as plus la permission « Créer un rôle » : ce rôle sera refusé.";
  }

  if (!mine.includes("roles.update")) {
    return role === null
      ? "Tu peux créer ce rôle, mais pas y ajouter de permissions : il te faudrait « Modifier les permissions d'un rôle »."
      : "Tu n'as plus la permission « Modifier les permissions d'un rôle » : tes changements seront refusés.";
  }

  const outOfReach = permissions.some(
    permission =>
      !permission.billable && !mayTickPermission(permission.key, role, mine),
  );

  return outOfReach
    ? "Tu ne peux ajouter que des permissions que tu as toi-même : les autres sont grisées."
    : null;
}

/**
 * The role no longer holds what it held when it was read: saving the boxes as
 * they are would undo somebody else's change without a word.
 */
export class RoleChangedError extends Error {
  constructor(message = "Ce rôle a changé entre-temps.") {
    super(message);
    this.name = "RoleChangedError";
  }
}

/**
 * What to say once the database has refused to save this role, given why and
 * what the account holds now: trying again is only worth offering to someone
 * who still has the right to. A role is saved whole or not at all, but an answer
 * lost on the way does not say which: only a conflict is sure of it.
 */
export function saveRefusal(
  role: Role | null,
  mine: readonly string[],
  cause: unknown,
): string {
  if (role === null) {
    return mine.includes("roles.create")
      ? "Le rôle n'a pas été créé. Vérifie les cases, puis réessaie."
      : "Le rôle n'a pas été créé : tu n'as plus la permission « Créer un rôle ».";
  }

  if (!mine.includes("roles.update")) {
    return "Enregistrement refusé : tu n'as plus la permission « Modifier les permissions d'un rôle ».";
  }

  return cause instanceof RoleChangedError
    ? "Ce rôle a changé entre-temps : rien n'a été enregistré. Revois les cases."
    : "L'enregistrement n'a pas été confirmé. Vérifie les cases, puis réessaie.";
}

/**
 * The key a new role is filed under, derived from the name it was given:
 * lowercase, accents dropped, anything else turned into a single dash.
 *
 * Derived rather than typed, because nothing reads it — it is the stable handle
 * a migration would name the role by, and asking for it would only be one more
 * field to get wrong. It is set once, at creation: renaming a role leaves the
 * key alone, so whatever already refers to it still finds it.
 */
export function roleKeyFrom(label: string): string {
  return (
    label
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      // A single dash at each end at most: the line above has already collapsed
      // every run into one. `-+` here would backtrack for nothing.
      .replace(/^-|-$/g, "")
  );
}

/**
 * Whether the app may delete this role at all. A role the application itself
 * provides — the administrator one above all — never goes away from a screen:
 * `roles_system_kept` refuses it in the database, and an administrator role is
 * neither given nor taken back from the app. So the button is **not shown**
 * rather than shown greyed under an explanation nobody can act on.
 */
export function mayDeleteRole(role: Role): boolean {
  return !role.isSystem && !role.isAdmin;
}

/**
 * Why a deletable role cannot be deleted *right now*, in the words the screen
 * shows, or `null` when it can. The refusal is the database's
 * (`roles_unassigned_on_delete`), so the button carries the reason instead of
 * letting the tap come back with an error — and this reason can be lifted, by
 * taking the role back from whoever wears it. The ones that never can are
 * {@link mayDeleteRole}'s business.
 *
 * Editing is deliberately not covered: an assigned role stays fully editable,
 * which is the whole point of having roles.
 */
export function roleDeleteBlocker(role: Role): string | null {
  if (role.assignedCount > 0) {
    return `Attribué à ${role.assignedCount} compte${role.assignedCount > 1 ? "s" : ""} : retire-le avant de le supprimer.`;
  }

  return null;
}

/** The roles an account wears, in the order the role list itself came in. */
export function accountRoles(account: Account, roles: readonly Role[]): Role[] {
  return roles.filter(role => account.roleIds.includes(role.id));
}

/**
 * The roles that may still be handed to an account: the ones it does not
 * already wear, minus the administrator ones. An administrator badge is given
 * in the database and nowhere else — the insert policy refuses it outright, so
 * offering it would be offering a click that comes back with an error.
 */
export function assignableRoles(
  account: Account,
  roles: readonly Role[],
): Role[] {
  return roles.filter(
    role => !role.isAdmin && !account.roleIds.includes(role.id),
  );
}

/**
 * Why this role cannot be taken back from an account, in the words the screen
 * shows, or `null` when it can. The refusal is the database's — the delete
 * policy on `user_roles` excludes administrator roles in so many words — so the
 * badge carries the reason instead of letting the tap come back with an error.
 */
export function roleRemovalBlocker(role: Role): string | null {
  if (role.isAdmin) {
    return "Rôle administrateur : il se retire en base de données, jamais depuis l'application.";
  }

  return null;
}

/**
 * How long a role's sentence may be. Restated by a check constraint in the
 * database, which is where it is actually enforced — this one only stops the
 * typing.
 */
export const MAX_ROLE_DESCRIPTION = 150;

/** What a round of ticking and unticking actually changes. */
export interface PermissionDiff {
  added: string[];
  removed: string[];
}

/**
 * What separates the role as it stands from the role as it is about to be
 * saved. Shown before writing anything: a grid of thirty-five boxes says what
 * is ticked, never what *changed*, and handing somebody rights is the kind of
 * thing one should read back in words before confirming.
 *
 * Both sides come out in catalogue order, so the recap reads down the same
 * order as the grid it was ticked in.
 */
export function permissionDiff(
  before: readonly string[],
  after: readonly string[],
  catalogue: readonly Permission[],
): PermissionDiff {
  const ordered = [...catalogue]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(permission => permission.key);

  return {
    added: ordered.filter(key => after.includes(key) && !before.includes(key)),
    removed: ordered.filter(
      key => before.includes(key) && !after.includes(key),
    ),
  };
}

/**
 * Everything the signed-in account's own rights follow from. Read whole, so
 * that a change can be tried on it before it is made.
 */
export interface AccessModel {
  /** The signed-in account. */
  me: UserId | null;
  permissions: readonly Permission[];
  roles: readonly Role[];
  accounts: readonly Account[];
  /** The roles it is looking through, or `null` outside a simulated view. */
  simulatedRoleIds: readonly RoleId[] | null;
}

/**
 * The permissions the signed-in account holds under this model. Restates
 * `my_permissions()`: what its roles grant, narrowed by a simulated view to
 * what the simulated roles list in so many words.
 */
export function heldPermissions({
  me,
  permissions,
  roles,
  accounts,
  simulatedRoleIds,
}: AccessModel): string[] {
  const worn = accounts
    .filter(account => account.userId === me)
    .flatMap(account => accountRoles(account, roles));
  const lookedThrough = roles.filter(role =>
    simulatedRoleIds?.includes(role.id),
  );

  return permissions
    .map(permission => permission.key)
    .filter(
      key =>
        worn.some(role => roleGrants(role, key)) &&
        (simulatedRoleIds === null ||
          lookedThrough.some(role => role.permissionKeys.includes(key))),
    );
}

/**
 * What to say before taking this role back from that account, when whoever
 * takes it could not give it again — or `undefined` when he could, or when
 * who that is could not be read.
 *
 * Judged on what he holds once it is done: taking a role off himself takes its
 * permissions with it, and maybe the very right to hand roles out.
 */
export function takeBackWarning(
  model: AccessModel,
  account: Account,
  role: Role,
): string | undefined {
  if (model.me === null) {
    return undefined;
  }

  const left = heldPermissions({
    ...model,
    accounts: model.accounts.map(other =>
      other.userId === account.userId
        ? { ...other, roleIds: other.roleIds.filter(id => id !== role.id) }
        : other,
    ),
  });

  if (
    left.includes("roles.read") &&
    left.includes("roles.assign") &&
    mayGiveRole(role, left)
  ) {
    return undefined;
  }

  return account.userId === model.me
    ? "Tu ne pourras pas te le rendre toi-même : il te manquera des permissions pour ça."
    : "Tu ne pourras pas le lui rendre : tu n'as pas toutes ses permissions.";
}

/**
 * The permissions this role loses once saved with `ticked`, and that whoever
 * saves it could not put back. Judged, as above, on what he holds afterwards:
 * he may wear the role, or be looking through it. None when who that is could
 * not be read.
 */
export function lostForGood(
  model: AccessModel,
  role: Role | null,
  ticked: readonly string[],
): string[] {
  if (model.me === null) {
    return [];
  }

  const { removed } = permissionDiff(
    role?.permissionKeys ?? [],
    ticked,
    model.permissions,
  );
  const left = heldPermissions({
    ...model,
    roles: model.roles.map(other =>
      other.id === role?.id ? { ...other, permissionKeys: [...ticked] } : other,
    ),
  });
  const mayStillEdit =
    left.includes("roles.read") && left.includes("roles.update");

  return removed.filter(key => !mayStillEdit || !left.includes(key));
}

/**
 * A view of the application narrowed to a set of roles, while staying signed in
 * as oneself.
 *
 * It is the database that narrows, not the screen: `has_permission()` intersects
 * the simulated roles with what the account really holds. So this carries no
 * permissions of its own — it names the roles and says when the view lapses,
 * and the permission list the rest of the app reads is already the narrowed one.
 */
export interface RoleSimulation {
  roleIds: RoleId[];
  /**
   * What those roles are called, carried here rather than looked up. Simulating
   * « Joueur » takes `roles.read` away, so the banner that has to name the role
   * is precisely the screen that may no longer read the role list.
   */
  roleLabels: string[];
  startedAt: string;
  /** ISO instant. Past it, the database ignores the row entirely. */
  expiresAt: string;
}

/**
 * How long a view lasts before the database hands the rights back on its own.
 * Restated by `start_role_simulation()`, which is where it is actually decided —
 * this one only writes it on the screen so the offer says what it commits to.
 */
export const SIMULATION_MINUTES = 15;

/**
 * The roles worth previewing: every role that is not an administrator one.
 *
 * An administrator role holds everything by carrying a flag rather than by
 * listing rights, and a simulation deliberately reads only listed rights — so
 * previewing one would empty the application instead of narrowing it. The
 * database refuses it too; this keeps the choice off the screen so the refusal
 * is never met as a failed tap.
 */
export function simulatableRoles(roles: readonly Role[]): Role[] {
  return roles.filter(role => !role.isAdmin);
}

/**
 * How long the view still has, in whole seconds, floored at zero.
 *
 * `now` is passed in rather than read here so the banner's countdown stays a
 * pure function of its inputs.
 */
export function simulationSecondsLeft(
  simulation: RoleSimulation,
  now: number,
): number {
  const left = Date.parse(simulation.expiresAt) - now;

  return left <= 0 ? 0 : Math.floor(left / 1000);
}

/** A countdown as the banner prints it: `m:ss`. */
export function formatSecondsLeft(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;

  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
