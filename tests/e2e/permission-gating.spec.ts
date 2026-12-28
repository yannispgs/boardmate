import { expect, type Locator, type Page, test } from "@playwright/test";

import { loginViaOtp } from "./utils/auth";
import { adminClient } from "./utils/supabase";

/**
 * Runs `act`, which starts or stops a simulation, and comes back once the
 * document load it fires has replaced the page. Starting loads the home screen
 * and stopping the Rôles tab, so the mark below covers both.
 *
 * Marking the current document and waiting for the mark to be gone is the
 * readiness condition, because what the page *shows* cannot tell the two
 * documents apart: while the load is committing there is briefly nothing on
 * screen, which satisfies « the banner is gone » exactly as the loaded page
 * does — and the navigation that follows is then aborted by the load still
 * landing.
 */
async function reloading(page: Page, act: () => Promise<void>) {
  await page.evaluate(() => {
    document.documentElement.dataset.beforeReload = "1";
  });

  await act();

  await expect(page.locator("html:not([data-before-reload])")).toHaveCount(1);
}

/** Creates a role holding exactly these permissions, and returns its id. */
async function seedRole(label: string, keys: string[]): Promise<string> {
  const admin = adminClient();
  const { data: role } = await admin
    .from("roles")
    .insert({ key: label.toLowerCase().replace(" ", "-"), label })
    .select("id")
    .single();
  const roleId = role?.id as string;

  await admin
    .from("role_permissions")
    .insert(keys.map(key => ({ role_id: roleId, permission_key: key })));

  return roleId;
}

/** Creates an account wearing exactly these roles, and returns its id. */
async function seedAccount(email: string, roleIds: string[]): Promise<string> {
  const admin = adminClient();
  const { data: created } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  const accountId = created?.user?.id as string;

  await admin
    .from("user_roles")
    .insert(roleIds.map(id => ({ user_id: accountId, role_id: id })));

  return accountId;
}

/** What the database says a role is called and holds. */
async function readRole(roleId: string) {
  const { data } = await adminClient()
    .from("roles")
    .select("label, role_permissions(permission_key)")
    .eq("id", roleId)
    .single();

  return {
    label: data?.label,
    keys: data?.role_permissions.map(link => link.permission_key).sort(),
  };
}

/** Takes a permission out of a role behind the screen's back. */
async function dropPermission(roleId: string, key: string) {
  await adminClient()
    .from("role_permissions")
    .delete()
    .eq("role_id", roleId)
    .eq("permission_key", key);
}

/**
 * Starts looking at the application through a role, which is the one way to be
 * somebody narrower without a second account. The role needs `roles.read`, so
 * that the panel that starts the simulation survives it.
 */
async function lookThrough(page: Page, label: string) {
  await page.goto("/admin");
  await page.getByRole("button", { name: "Rôles" }).click();

  const panel = page.getByTestId("role-simulation");
  await panel.getByRole("button", { name: label }).click();
  await reloading(page, () =>
    panel.getByRole("button", { name: "Lancer la vue simulée" }).click(),
  );

  await expect(page.getByText(/Vue simulée/)).toBeVisible();
}

// Unconditionally: a view left running would follow the shared session into
// every scenario that comes after this one.
test.afterEach(async () => {
  await adminClient()
    .from("permission_simulations")
    .delete()
    .not("user_id", "is", null);
});

/**
 * The interface offers only what the account may do (full-suite only —
 * untagged).
 *
 * The role below may read every screen and write nothing, so every control on
 * them has to be gone. The database would have refused each of these writes
 * anyway — what is asserted here is that the reader is no longer invited to
 * attempt them.
 */
test("withholds the controls the account has no permission for", async ({
  page,
}) => {
  const admin = adminClient();
  const suffix = Date.now().toString(36);
  const label = `Lecteur ${suffix}`;
  const player = `Gate ${suffix}`;

  // Reading rights only, deliberately.
  const roleId = await seedRole(label, [
    "players.read",
    "boardgames.read",
    "games.read",
    "faq.read",
    "feedback.read",
    "roles.read",
  ]);

  const { data: seeded } = await admin
    .from("players")
    .insert({ name: player })
    .select("id")
    .single();
  const playerId = seeded?.id as string;

  try {
    await lookThrough(page, label);

    // Players: the row keeps the name and loses both controls, and the bar at
    // the bottom no longer offers to add one.
    await page.goto("/players");
    await expect(page.getByText(player)).toBeVisible();

    await expect(
      page.getByRole("button", { name: `Désactiver ${player}` }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: `Supprimer ${player}` }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "+ Ajouter un joueur" }),
    ).toHaveCount(0);

    // Boardgames and parties: the lists are readable, the ways to write are not.
    await page.goto("/boardgames");
    await expect(
      page.getByRole("link", { name: "+ Ajouter un jeu" }),
    ).toHaveCount(0);

    await page.goto("/games");
    await expect(
      page.getByRole("link", { name: "+ Nouvelle partie" }),
    ).toHaveCount(0);

    // Feedback: the box is still readable without the form to file into it.
    await page.goto("/feedback");
    await expect(page.getByRole("button", { name: "Envoyer" })).toHaveCount(0);

    // Back to being oneself, and the controls come back with the rights.
    await reloading(page, () =>
      page.getByRole("button", { name: "Quitter" }).click(),
    );

    await expect(page.getByText(/Vue simulée/)).toHaveCount(0);

    await page.goto("/players");
    await expect(
      page.getByRole("button", { name: `Désactiver ${player}` }),
    ).toBeVisible();
  } finally {
    await admin.from("players").delete().eq("id", playerId);
    await admin.from("roles").delete().eq("id", roleId);
  }
});

/** Opens the editor on a role, from the tab that lists them. */
async function openEditor(page: Page, label: string) {
  await page.goto("/admin");
  await page.getByRole("button", { name: "Rôles" }).click();
  await page.getByRole("button", { name: `Modifier ${label}` }).click();

  return page.getByRole("dialog", { name: "Modifier le rôle" });
}

/** Presses « Enregistrer » in the editor, and hands back the recap it opens. */
async function review(page: Page, editor: Locator) {
  await editor.getByRole("button", { name: "Enregistrer" }).click();

  return page.getByRole("dialog").filter({ hasText: /Enregistrer les modif/ });
}

/**
 * Composing and handing out stop at what the account holds itself: the rest is
 * shown, greyed, with the reason above it — and what could not be given back is
 * said before it is taken away.
 */
test("offers no permission and no role beyond what the account holds", async ({
  page,
}) => {
  const admin = adminClient();
  const suffix = Date.now().toString(36);
  const own = `Intendant ${suffix}`;
  const richer = `Archiviste ${suffix}`;
  const email = `gate_${suffix}@example.com`;
  const roleIds: string[] = [];
  let accountId: string | undefined;

  try {
    roleIds.push(
      await seedRole(own, [
        "roles.read",
        "roles.update",
        "roles.assign",
        "faq.read",
      ]),
    );
    const richerId = await seedRole(richer, ["games.delete"]);
    roleIds.push(richerId);

    accountId = await seedAccount(email, [richerId]);

    await lookThrough(page, own);
    const editor = await openEditor(page, richer);
    const box = (key: string) =>
      editor.getByRole("checkbox", { name: key, exact: true });

    await expect(
      editor.getByText(/que des permissions que tu as toi-même/),
    ).toBeVisible();
    await expect(box("players.delete")).toBeDisabled();
    await expect(box("faq.read")).toBeEnabled();

    // Already in the role: it comes off, and back on while nothing is saved.
    await box("games.delete").uncheck();
    const recap = await review(page, editor);
    await expect(
      recap.getByText("Tu ne pourras pas remettre toi-même : games.delete."),
    ).toBeVisible();
    await recap.getByRole("button", { name: "Annuler" }).click();
    await box("games.delete").check();

    await page.goto("/admin");
    await page.getByRole("button", { name: "Comptes" }).click();

    await expect(
      page.getByText(/qu'un rôle dont tu as toutes les permissions/),
    ).toBeVisible();

    const picker = page.getByLabel(/^Rôle à attribuer à/).first();
    await expect(
      picker.getByRole("option", { name: own, exact: true }),
    ).toBeEnabled();

    // Whoever wears it is not offered it again: read on somebody else's card.
    const account = page.getByRole("listitem").filter({ hasText: email });
    await expect(
      page
        .getByRole("option", { name: richer, exact: true, disabled: true })
        .first(),
    ).toBeAttached();

    await account.getByRole("button", { name: `Retirer ${richer}` }).click();
    await expect(
      page.getByText(/Tu ne pourras pas le lui rendre/),
    ).toBeVisible();
  } finally {
    if (accountId) {
      await admin.auth.admin.deleteUser(accountId);
    }

    await admin.from("roles").delete().in("id", roleIds);
  }
});

/**
 * A right lost while the editor is open: the save is refused by the database,
 * and the screen has to catch up, or trying again would fail the same way for
 * ever.
 */
test("catches up with the account's rights after a refused save", async ({
  page,
}) => {
  const admin = adminClient();
  const suffix = Date.now().toString(36);
  const own = `Greffier ${suffix}`;
  const target = `Stagiaire ${suffix}`;
  const renamed = `Apprenti ${suffix}`;
  const roleIds: string[] = [];

  try {
    const ownId = await seedRole(own, [
      "roles.read",
      "roles.update",
      "faq.read",
    ]);
    roleIds.push(ownId, await seedRole(target, ["roles.read"]));

    await lookThrough(page, own);
    const editor = await openEditor(page, target);
    const faq = editor.getByRole("checkbox", { name: "faq.read", exact: true });

    await editor.getByLabel("Nom du rôle").fill(renamed);
    await faq.check();

    await dropPermission(ownId, "faq.read");

    await (await review(page, editor))
      .getByRole("button", { name: "Enregistrer" })
      .click();

    // Refused whole: the name did not go through without the permission.
    await expect(editor.getByText(/n'a pas été confirmé/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Modifier ${target}` }),
    ).toBeAttached();

    // The box that got it refused comes off, and does not go back on.
    await faq.uncheck();
    await expect(faq).toBeDisabled();

    // What is left, the name, is saved.
    await (await review(page, editor))
      .getByRole("button", { name: "Enregistrer" })
      .click();
    await expect(editor).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: `Modifier ${renamed}` }),
    ).toBeVisible();
  } finally {
    await admin.from("roles").delete().in("id", roleIds);
  }
});

/**
 * A permission taken off a role while its editor is open: the boxes still show
 * it ticked, and saving them must not hand it back without a word.
 */
test("does not put back unseen what was taken off a role meanwhile", async ({
  page,
}) => {
  const suffix = Date.now().toString(36);
  const target = `Archiviste ${suffix}`;
  const renamed = `Conservateur ${suffix}`;
  const roleIds: string[] = [];

  try {
    const targetId = await seedRole(target, ["faq.read", "games.delete"]);
    roleIds.push(targetId);

    const editor = await openEditor(page, target);
    const box = (key: string) =>
      editor.getByRole("checkbox", { name: key, exact: true });

    await editor.getByLabel("Nom du rôle").fill(renamed);
    await box("faq.update").check();

    await dropPermission(targetId, "games.delete");

    // The recap knows nothing of it yet: only the database can.
    const first = await review(page, editor);
    await expect(first.getByText("+ 1 permission ajoutée")).toBeVisible();
    await expect(first.getByText("games.delete")).toHaveCount(0);
    await first.getByRole("button", { name: "Enregistrer" }).click();

    await expect(editor.getByText(/a changé entre-temps/)).toBeVisible();
    expect(await readRole(targetId)).toEqual({
      label: target,
      keys: ["faq.read"],
    });

    // Still ticked, but now announced for what it is: an addition.
    await expect(box("games.delete")).toBeChecked();
    const second = await review(page, editor);
    await expect(second.getByText("+ 2 permissions ajoutées")).toBeVisible();
    await expect(second.getByText("games.delete")).toBeVisible();
    await second.getByRole("button", { name: "Annuler" }).click();

    await box("games.delete").uncheck();
    await (await review(page, editor))
      .getByRole("button", { name: "Enregistrer" })
      .click();

    await expect(editor).toHaveCount(0);
    expect(await readRole(targetId)).toEqual({
      label: renamed,
      keys: ["faq.read", "faq.update"],
    });
  } finally {
    await adminClient().from("roles").delete().in("id", roleIds);
  }
});

/** Only a name changed in the editor is sent: this one was not. */
test("leaves alone a name changed by somebody else meanwhile", async ({
  page,
}) => {
  const suffix = Date.now().toString(36);
  const target = `Greffier ${suffix}`;
  const renamed = `Notaire ${suffix}`;
  const roleIds: string[] = [];

  try {
    const targetId = await seedRole(target, ["faq.read"]);
    roleIds.push(targetId);

    const editor = await openEditor(page, target);
    await editor
      .getByRole("checkbox", { name: "faq.update", exact: true })
      .check();

    await adminClient()
      .from("roles")
      .update({ label: renamed })
      .eq("id", targetId);

    await (await review(page, editor))
      .getByRole("button", { name: "Enregistrer" })
      .click();

    await expect(editor).toHaveCount(0);
    expect(await readRole(targetId)).toEqual({
      label: renamed,
      keys: ["faq.read", "faq.update"],
    });
  } finally {
    await adminClient().from("roles").delete().in("id", roleIds);
  }
});

/**
 * Taking off one's only role the right to read and edit roles goes through, and
 * the screen it was done from is left with something to show.
 */
test("lets an account give up its own right to edit roles", async ({
  browser,
}) => {
  const admin = adminClient();
  const suffix = Date.now().toString(36);
  const own = `Démissionnaire ${suffix}`;
  const email = `quit_${suffix}@example.com`;
  const roleIds: string[] = [];
  let accountId: string | undefined;
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });

  try {
    const ownId = await seedRole(own, [
      "roles.read",
      "roles.update",
      "faq.read",
    ]);
    roleIds.push(ownId);
    accountId = await seedAccount(email, roleIds);

    const page = await context.newPage();
    await loginViaOtp(page, email, { asAdmin: false });

    const crashes: Error[] = [];
    page.on("pageerror", crash => crashes.push(crash));

    const editor = await openEditor(page, own);

    for (const key of ["roles.read", "roles.update"]) {
      await editor.getByRole("checkbox", { name: key, exact: true }).uncheck();
    }

    await (await review(page, editor))
      .getByRole("button", { name: "Enregistrer" })
      .click();

    await expect(editor).toHaveCount(0);
    await expect(
      page.getByText(/n'a pas la permission « Consulter les rôles »/),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Rôles" })).toHaveCount(0);
    await expect(page.getByText("faq.read", { exact: true })).toBeVisible();
    await expect(page.getByText(/Impossible de charger/)).toHaveCount(0);
    expect((await readRole(ownId)).keys).toEqual(["faq.read"]);

    // Nor does coming back to it.
    await page.reload();
    await expect(page.getByText("faq.read", { exact: true })).toBeVisible();
    expect(crashes).toEqual([]);
  } finally {
    await context.close();

    if (accountId) {
      await admin.auth.admin.deleteUser(accountId);
    }

    await admin.from("roles").delete().in("id", roleIds);
  }
});

/**
 * A role is created whole or not at all: refused, it leaves nothing behind, so
 * the same name is still free for the next try.
 */
test("leaves no role behind when creating one is refused", async ({ page }) => {
  const admin = adminClient();
  const suffix = Date.now().toString(36);
  const own = `Fondateur ${suffix}`;
  const label = `Nouveau venu ${suffix}`;
  const roleIds: string[] = [];

  try {
    const ownId = await seedRole(own, [
      "roles.read",
      "roles.create",
      "roles.update",
      "faq.read",
    ]);
    roleIds.push(ownId);

    await lookThrough(page, own);
    await page.goto("/admin");
    await page.getByRole("button", { name: "Rôles" }).click();
    await page.getByRole("button", { name: "Nouveau rôle" }).click();

    const editor = page.getByRole("dialog", { name: "Nouveau rôle" });
    const recap = page.getByRole("dialog").filter({ hasText: /Créer le rôle/ });
    const faq = editor.getByRole("checkbox", { name: "faq.read", exact: true });

    await editor.getByLabel("Nom du rôle").fill(label);
    await faq.check();

    // The right goes while the editor is open.
    await dropPermission(ownId, "faq.read");

    await editor.getByRole("button", { name: "Enregistrer" }).click();
    await recap.getByRole("button", { name: "Enregistrer" }).click();
    // The reason shown is the refusal, not a name the refused try left taken.
    await expect(editor.getByText(/n'a pas été créé/)).toBeVisible();
    await expect(editor.getByText("Un rôle porte déjà ce nom.")).toHaveCount(0);

    await faq.uncheck();
    await editor.getByRole("button", { name: "Enregistrer" }).click();
    await recap.getByRole("button", { name: "Enregistrer" }).click();

    await expect(editor).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: `Modifier ${label}` }),
    ).toBeVisible();
  } finally {
    await admin.from("roles").delete().in("id", roleIds);
    await admin.from("roles").delete().eq("label", label);
  }
});

/** Creating a role is one right, filling it another: the boxes say so. */
test("lets an account that only creates roles tick nothing", async ({
  page,
}) => {
  const own = `Baptiseur ${Date.now().toString(36)}`;
  const roleIds: string[] = [];

  try {
    roleIds.push(await seedRole(own, ["roles.read", "roles.create"]));

    await lookThrough(page, own);
    await page.goto("/admin");
    await page.getByRole("button", { name: "Rôles" }).click();
    await page.getByRole("button", { name: "Nouveau rôle" }).click();

    const editor = page.getByRole("dialog", { name: "Nouveau rôle" });
    await expect(
      editor.getByText(/mais pas y ajouter de permissions/),
    ).toBeVisible();
    // Held by the account, and still not its to put in a role.
    await expect(
      editor.getByRole("checkbox", { name: "roles.read", exact: true }),
    ).toBeDisabled();
    await expect(editor.getByRole("checkbox", { disabled: false })).toHaveCount(
      0,
    );
  } finally {
    await adminClient().from("roles").delete().in("id", roleIds);
  }
});

/**
 * What one takes off oneself is compared with what is left afterwards: the
 * rights that came with the role are gone by the time one would want it back.
 */
test("warns whoever takes away a right he only holds through that role", async ({
  browser,
}) => {
  const admin = adminClient();
  const suffix = Date.now().toString(36);
  const steward = `Régisseur ${suffix}`;
  const extra = `Rédacteur ${suffix}`;
  const email = `self_${suffix}@example.com`;
  const roleIds: string[] = [];
  let accountId: string | undefined;
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });

  try {
    roleIds.push(
      await seedRole(steward, ["roles.read", "roles.assign", "roles.update"]),
      await seedRole(extra, ["faq.create"]),
    );
    accountId = await seedAccount(email, roleIds);

    const page = await context.newPage();
    await loginViaOtp(page, email, { asAdmin: false });

    // Off the role he wears: the other one leaves him the means to edit it, not
    // the permission itself.
    const editor = await openEditor(page, extra);
    await editor
      .getByRole("checkbox", { name: "faq.create", exact: true })
      .uncheck();
    await expect(
      (await review(page, editor)).getByText(
        "Tu ne pourras pas remettre toi-même : faq.create.",
      ),
    ).toBeVisible();

    // Off himself.
    await page.goto("/admin");
    await page.getByRole("button", { name: "Comptes" }).click();
    await page
      .getByRole("listitem")
      .filter({ hasText: email })
      .getByRole("button", { name: `Retirer ${extra}` })
      .click();
    await expect(
      page.getByText(/Tu ne pourras pas te le rendre toi-même/),
    ).toBeVisible();
  } finally {
    await context.close();

    if (accountId) {
      await admin.auth.admin.deleteUser(accountId);
    }

    await admin.from("roles").delete().in("id", roleIds);
  }
});

/** The right to edit goes while the editor is open on an existing role. */
test("says an edit will be refused, not that a role can be created", async ({
  page,
}) => {
  const suffix = Date.now().toString(36);
  const own = `Copiste ${suffix}`;
  const target = `Novice ${suffix}`;
  const roleIds: string[] = [];

  try {
    const ownId = await seedRole(own, ["roles.read", "roles.update"]);
    roleIds.push(ownId, await seedRole(target, ["roles.read"]));

    await lookThrough(page, own);
    const editor = await openEditor(page, target);
    await editor.getByLabel("Nom du rôle").fill(`Expert ${suffix}`);

    await dropPermission(ownId, "roles.update");
    await (await review(page, editor))
      .getByRole("button", { name: "Enregistrer" })
      .click();

    await expect(
      editor.getByText(/tes changements seront refusés/),
    ).toBeVisible();
    // Nor that trying again could help.
    await expect(editor.getByText(/Enregistrement refusé/)).toBeVisible();
    await expect(editor.getByText(/réessaie/)).toHaveCount(0);
    await expect(editor.getByText(/Tu peux créer ce rôle/)).toHaveCount(0);
  } finally {
    await adminClient().from("roles").delete().in("id", roleIds);
  }
});
