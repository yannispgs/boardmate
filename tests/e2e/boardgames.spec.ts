import { draftKeys, resumedNotice } from "./utils/draft";
import { adminClient } from "./utils/supabase";
import { expect, type Page, test } from "./utils/test";

/**
 * Boardgame management (exhaustive, full-suite only — untagged). Covers the CRUD
 * lifecycle, the deactivate/reactivate flow, and the three logo sources.
 */

/** 1×1 transparent PNG, fed to the file picker without a fixture on disk. */
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** The logo of the games made by {@link createWithLogo}. */
const STORED_LOGO = "https://cdn.example.com/stored-logo.png";

/** The requests sending a file to Storage. */
const STORAGE_UPLOADS = "**/storage/v1/object/**";

/** Inserts a game that already has a logo, and returns its id. */
async function createWithLogo(prefix: string): Promise<string> {
  const { data } = await adminClient()
    .from("boardgames")
    .insert({
      name: `${prefix}-${Date.now().toString(36)}`,
      min_players: 2,
      max_players: 4,
      logo_url: STORED_LOGO,
    })
    .select("id")
    .single()
    .throwOnError();

  return data.id;
}

/**
 * A clipboard holding an image but answering only once {@link allowClipboard}
 * is called, as a permission prompt left open would.
 */
async function holdClipboard(page: Page) {
  await page.addInitScript(() => {
    navigator.clipboard.read = async () => {
      await new Promise(resolve => {
        window.addEventListener("allow-clipboard", resolve, { once: true });
      });

      return [
        new ClipboardItem({
          "image/png": new Blob(["logo"], { type: "image/png" }),
        }),
      ];
    };
  });
}

/** Answers the clipboard read held by {@link holdClipboard}. */
async function allowClipboard(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("allow-clipboard"));
  });
}

/** Goes back to the saved logo from the picker. */
async function cancelLogoChange(page: Page) {
  await page
    .getByRole("button", { name: "Annuler la modification du logo" })
    .click();
  await expect(
    page.getByRole("button", { name: "Modifier le logo" }),
  ).toBeVisible();
}

/** Saves the form, and checks the game kept the logo it had. */
async function expectStoredLogoSaved(page: Page, id: string) {
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Enregistré ✓")).toBeVisible();

  const { data } = await adminClient()
    .from("boardgames")
    .select("logo_url")
    .eq("id", id)
    .single();

  expect(data?.logo_url).toBe(STORED_LOGO);
}

test("creates, edits and deletes a boardgame", async ({ page }) => {
  const name = `E2E Jeu ${Date.now().toString(36)}`;
  const renamed = `${name} v2`;

  await page.goto("/boardgames");

  // Adding a game is now a dedicated page, not an inline panel.
  await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
  await expect(page).toHaveURL(/\/boardgames\/new$/);
  await page.getByLabel("Nom du jeu").fill(name);
  await page.getByLabel("Joueurs min").fill("2");
  await page.getByLabel("Joueurs max").fill("5");
  await page.getByLabel("Conseillé min").fill("3");
  await page.getByLabel("Conseillé max").fill("4");
  await page.getByLabel("Durée moyenne (min)").fill("45");
  await page.getByLabel("Nombre de tours (vide = illimité)").fill("20");
  // A table of its own: the chip opens the one field, the general count shown
  // in it until something is typed.
  await page.getByRole("button", { name: "3 joueurs", exact: true }).click();
  const atThree = page.getByLabel("Nombre de tours à 3 joueurs");
  await expect(atThree).toHaveAttribute("placeholder", "20");
  await atThree.fill("15");
  await expect(
    page.getByRole("button", { name: "3 joueurs : 15 tours" }),
  ).toBeVisible();
  await page.getByLabel("Tags (séparés par des virgules)").fill("famille, dés");
  await page.getByRole("button", { name: "Ajouter" }).click();

  await expect(page.getByText(name, { exact: true })).toBeVisible();

  // The row itself opens the game, on its first tab: the game's own name titles
  // the page, and the round limit round-trips into the form under it.
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(/\/boardgames\/[0-9a-f-]+\/edit$/);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(
    page.getByLabel("Nombre de tours (vide = illimité)"),
  ).toHaveValue("20");
  await expect(
    page.getByRole("button", { name: "3 joueurs : 15 tours" }),
  ).toBeVisible();
  await page.getByLabel("Nom du jeu").fill(renamed);
  // Saving stays on the settings page (it's the game's hub) and confirms.
  // The tick is part of the match: « Enregistré » alone is a case-insensitive
  // substring of the danger zone's « une partie y est enregistrée », which sits
  // on this same page — the assertion would pass before the save even started.
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText("Enregistré ✓")).toBeVisible();

  // Back to the list to see the rename.
  await page.getByRole("link", { name: "← Jeux" }).click();
  await expect(page.getByText(renamed, { exact: true })).toBeVisible();
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);

  // Deleting is no longer a small red target on a row: it waits at the foot of
  // the game's own settings, where you went on purpose.
  await page.getByRole("link", { name: renamed, exact: true }).click();
  await page.getByRole("button", { name: `Supprimer ${renamed}` }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Supprimer" }).click();

  // Deleting the game you were looking at leaves you where it used to be.
  await expect(page).toHaveURL(/\/boardgames$/);
  await expect(page.getByText(renamed, { exact: true })).toHaveCount(0);
});

test("edits a boardgame's scoring type", async ({ page }) => {
  const name = `E2E Score ${Date.now().toString(36)}`;

  try {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill(name);

    // Scoring (lowest wins), simultaneous mode, coop kind, 2×d6 dice tracking.
    await page.getByLabel("Ce jeu se joue avec des points").check();

    // The tip describing the accepted values sits inside the field's own
    // `label`, where a click normally lands on the select: reading it must
    // open the bubble and leave the field untouched.
    await page
      .getByRole("button", { name: "Compétitif, coopératif ou hybride" })
      .click();
    await expect(page.getByText("se déroule comme un jeu")).toBeVisible();
    await expect(page.getByLabel("Type de jeu")).toHaveValue("competitive");

    await page.getByLabel("Condition de victoire").selectOption("lowest");
    await page.getByLabel("Mode de jeu").selectOption("simultaneous");
    await page.getByLabel("Type de jeu").selectOption("cooperative");
    await page.getByLabel("Suivre les lancers de dés").check();
    await page.getByLabel("Nombre de dés").fill("2");
    await page.getByLabel("Faces par dé").fill("6");
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    // Re-open the edit form: all of it round-trips.
    await page.getByRole("link", { name, exact: true }).click();
    await expect(
      page.getByLabel("Ce jeu se joue avec des points"),
    ).toBeChecked();
    await expect(page.getByLabel("Condition de victoire")).toHaveValue(
      "lowest",
    );
    await expect(page.getByLabel("Mode de jeu")).toHaveValue("simultaneous");
    await expect(page.getByLabel("Type de jeu")).toHaveValue("cooperative");
    await expect(page.getByLabel("Suivre les lancers de dés")).toBeChecked();
    await expect(page.getByLabel("Nombre de dés")).toHaveValue("2");
    await expect(page.getByLabel("Faces par dé")).toHaveValue("6");
  } finally {
    await adminClient().from("boardgames").delete().eq("name", name);
  }
});

test("builds a category scoresheet from the edit form", async ({ page }) => {
  const name = `E2E Cat ${Date.now().toString(36)}`;

  try {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill(name);

    // Scored, tallied by categories: a section with a field + a standalone one.
    await page.getByLabel("Ce jeu se joue avec des points").check();
    await page.getByLabel("Décompte des points").selectOption("categories");

    // The category sheet is collapsed by default — open it to edit it.
    await page.getByText("Détail des catégories", { exact: true }).click();
    await page.getByRole("button", { name: "+ Section" }).click();
    await page.getByPlaceholder("Nom de la section").fill("Animaux");
    await page.getByRole("button", { name: "+ Champ dans la section" }).click();
    await page.getByPlaceholder("Nom du champ").first().fill("Ours");

    await page.getByRole("button", { name: "+ Champ", exact: true }).click();
    await page.getByPlaceholder("Nom du champ").last().fill("Bonus");

    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    // Re-open: the whole sheet round-trips into the editor.
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByLabel("Décompte des points")).toHaveValue(
      "categories",
    );
    // Expand the collapsed category sheet to inspect it.
    await page.getByText("Détail des catégories", { exact: true }).click();
    await expect(page.getByPlaceholder("Nom de la section")).toHaveValue(
      "Animaux",
    );
    const fields = page.getByPlaceholder("Nom du champ");
    await expect(fields.nth(0)).toHaveValue("Ours");
    await expect(fields.nth(1)).toHaveValue("Bonus");
  } finally {
    await adminClient().from("boardgames").delete().eq("name", name);
  }
});

test("creates a game with no clock and its own tie-break rule", async ({
  page,
}) => {
  const name = `E2E Sans chrono ${Date.now().toString(36)}`;
  const admin = adminClient();

  try {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill(name);

    // A game whose turns go by too fast to time (Papayoo, Duck & Cover): the
    // clock used to be a migration's business, so a game added here was timed
    // whether it made sense or not.
    await page.getByLabel("Chronométrer les tours").uncheck();

    await page.getByLabel("Ce jeu se joue avec des points").check();
    await page.getByLabel("Condition de victoire").selectOption("lowest");

    await page.getByText("Départage des égalités").click();

    // The tip explaining the order sits in the summary, where a click normally
    // closes the drawer: reading it must not hide what it explains.
    await page.getByRole("button", { name: "Ordre des règles" }).click();
    await expect(page.getByText("Les règles sont essayées")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "+ Règle de départage" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "+ Règle de départage" }).click();
    await page
      .getByLabel("Nom de la règle")
      .fill("Le moins de cartes révélées");
    await page.getByLabel("Qui l'emporte").selectOption("lowest");
    await page
      .getByLabel("Aide affichée à la saisie (facultatif)")
      .fill("Cartes révélées devant chaque joueur");

    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    // What actually reached the database — the whole point of the change.
    const { data: saved } = await admin
      .from("boardgames")
      .select("is_timed, scoring")
      .eq("name", name)
      .single();

    expect(saved?.is_timed).toBe(false);
    expect(
      (saved?.scoring as { tieBreak: unknown[] } | undefined)?.tieBreak,
    ).toEqual([
      {
        key: expect.any(String),
        label: "Le moins de cartes révélées",
        direction: "lowest",
        source: "ask",
        help: "Cartes révélées devant chaque joueur",
      },
    ]);

    // Re-open the settings: both round-trip into the form.
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByLabel("Chronométrer les tours")).not.toBeChecked();
    await page.getByText("Départage des égalités").click();
    await expect(page.getByLabel("Nom de la règle")).toHaveValue(
      "Le moins de cartes révélées",
    );
    await expect(page.getByLabel("Qui l'emporte")).toHaveValue("lowest");

    // Deleting the last rule leaves no empty list behind: a game with no rule
    // shares the victory, which is not the same thing as a rule that fits
    // nobody.
    await page.getByRole("button", { name: "Supprimer la règle" }).click();

    // Checked before saving: were the form ever put back the way the database
    // still holds it, the save below would write the rule again and the failure
    // would land on the row, three lines away from what actually went wrong.
    await expect(page.getByLabel("Nom de la règle")).toBeHidden();

    await page
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    // The tick matters here more than anywhere: this is the only thing standing
    // between the click and the row read below, and « Enregistré » alone
    // already matches the danger zone's static text on this page — so the read
    // used to race a write nothing had waited for.
    await expect(page.getByText("Enregistré ✓")).toBeVisible();

    const { data: cleared } = await admin
      .from("boardgames")
      .select("scoring")
      .eq("name", name)
      .single();

    expect(cleared?.scoring).not.toHaveProperty("tieBreak");
  } finally {
    await admin.from("boardgames").delete().eq("name", name);
  }
});

test("ranks a tie-break on a line of the category sheet", async ({ page }) => {
  const name = `E2E Ligne ${Date.now().toString(36)}`;
  const admin = adminClient();

  try {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill(name);
    await page.getByLabel("Ce jeu se joue avec des points").check();

    // Totalled by hand, the game has no line to offer.
    await page.getByText("Départage des égalités").click();
    await page.getByRole("button", { name: "+ Règle de départage" }).click();
    await page.getByLabel("Nom de la règle").fill("Le plus de PV en Théories");
    await expect(
      page.getByRole("option", {
        name: "Points d'une ligne de la feuille",
      }),
    ).toHaveCount(0);

    await page.getByLabel("Décompte des points").selectOption("categories");
    await page.getByText("Détail des catégories", { exact: true }).click();
    await page.getByRole("button", { name: "+ Champ", exact: true }).click();
    await page.getByPlaceholder("Nom du champ").last().fill("Découvertes");
    await page.getByRole("button", { name: "+ Champ", exact: true }).click();
    await page.getByPlaceholder("Nom du champ").last().fill("Théories");

    await page
      .getByLabel("Valeur comparée")
      .selectOption("Points d'une ligne de la feuille");
    // The sheet's first line is picked straight away, never nothing.
    const line = page.getByLabel("Ligne de la feuille");

    await expect(line).toHaveValue(/.+/);
    await line.selectOption("Théories");
    // Nothing to ask the table: no direction, no hint.
    await expect(page.getByLabel("Qui l'emporte")).toHaveCount(0);

    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    const { data: saved } = await admin
      .from("boardgames")
      .select("scoring")
      .eq("name", name)
      .single();
    const scoring = saved?.scoring as {
      sheet: Array<{ key: string; label: string }>;
      tieBreak: unknown[];
    };
    const theories = scoring.sheet.find(l => l.label === "Théories")?.key;

    expect(scoring.tieBreak).toEqual([
      {
        key: expect.any(String),
        label: "Le plus de PV en Théories",
        direction: "highest",
        source: "category",
        category: theories,
      },
    ]);

    // Re-open: the line round-trips into the editor.
    await page.getByRole("link", { name, exact: true }).click();
    await page.getByText("Départage des égalités").click();
    await expect(page.getByLabel("Ligne de la feuille")).toHaveValue(
      theories as string,
    );

    // Totalled by hand now, the rule has no line left: said on the rule, and
    // the save refused rather than the rule dropped unseen.
    await page.getByLabel("Décompte des points").selectOption("total");
    await expect(
      page.getByText("Ce jeu n'est plus compté par catégories"),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    await expect(
      page.getByText(
        "La règle de départage « Le plus de PV en Théories » porte sur une ligne de la feuille",
      ),
    ).toBeVisible();

    const { data: kept } = await admin
      .from("boardgames")
      .select("scoring")
      .eq("name", name)
      .single();

    expect((kept?.scoring as typeof scoring | undefined)?.tieBreak).toEqual(
      scoring.tieBreak,
    );
  } finally {
    await admin.from("boardgames").delete().eq("name", name);
  }
});

test("deactivates then reactivates a boardgame", async ({ page }) => {
  const name = `E2E Off ${Date.now().toString(36)}`;

  try {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill(name);
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    // Never played → deactivation is immediate (no confirmation).
    await page.getByRole("button", { name: `Désactiver ${name}` }).click();

    // It now sits behind the collapsed "Désactivés" disclosure.
    const reactivate = page.getByRole("button", { name: `Réactiver ${name}` });
    await expect(reactivate).toBeHidden();
    await page.getByText(/Désactivés ·/).click();
    await expect(reactivate).toBeVisible();

    await reactivate.click();
    await expect(
      page.getByRole("button", { name: `Désactiver ${name}` }),
    ).toBeVisible();
  } finally {
    await adminClient().from("boardgames").delete().eq("name", name);
  }
});

test("offers three logo sources and uploads a file", async ({ page }) => {
  await page.goto("/boardgames");
  await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();

  // File is the default source: its picker is shown.
  await expect(
    page.getByRole("button", { name: "URL", exact: true }),
  ).toBeVisible();

  // URL source → the URL input appears.
  await page.getByRole("button", { name: "URL", exact: true }).click();
  await expect(page.getByLabel("URL du logo (PNG ou JPEG)")).toBeVisible();

  // Paste source → the paste zone appears.
  await page.getByRole("button", { name: "Coller", exact: true }).click();
  await expect(page.getByLabel("Zone de collage du logo")).toBeVisible();

  // Back to File → upload a PNG and see the preview.
  await page.getByRole("button", { name: "Fichier", exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: PNG_1PX,
  });
  await expect(page.getByRole("img", { name: "Logo" })).toBeVisible();

  await page.getByRole("button", { name: "Annuler" }).click();
});

test("edits a boardgame with a logo without touching it", async ({ page }) => {
  const id = await createWithLogo("Logo");

  try {
    await page.goto(`/boardgames/${id}/edit`);

    // The existing logo shows as a preview + a "Modifier le logo" button — it is
    // NOT loaded into the URL picker (whose re-validation would fail on save).
    await expect(
      page.getByRole("button", { name: "Modifier le logo" }),
    ).toBeVisible();
    await expect(page.getByRole("img", { name: "Logo" })).toBeVisible();
    await expect(page.getByLabel("URL du logo (PNG ou JPEG)")).toHaveCount(0);

    // Saving without touching the logo succeeds — no validation error.
    await page
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    // Read the page's own alerts rather than its prose: the settings now end on
    // a deletion block that says out loud what deleting a played game makes
    // impossible, and a word-match would take that for a failure. Scoped to
    // `main` because Next's route announcer is an empty alert of its own,
    // outside it, on every page.
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);

    // Clicking "modifier" reveals the picker (and a way to cancel back).
    await page.getByRole("button", { name: "Modifier le logo" }).click();
    await expect(
      page.getByRole("button", { name: "Fichier", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Annuler la modification du logo" })
      .click();
    await expect(
      page.getByRole("button", { name: "Modifier le logo" }),
    ).toBeVisible();
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

/** Holds the next saves of a boardgame until the function returned is called. */
async function holdSaves(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>(resolve => {
    release = resolve;
  });

  await page.route("**/rest/v1/boardgames?*", async route => {
    if (route.request().method() === "PATCH") {
      await released;
    }

    await route.continue();
  });

  return release;
}

test("leaves the logo picker open when it was opened during a save", async ({
  page,
}) => {
  const id = await createWithLogo("Logo-pendant");

  try {
    await page.goto(`/boardgames/${id}/edit`);
    await expect(
      page.getByRole("button", { name: "Modifier le logo" }),
    ).toBeVisible();

    // Hold the save until the picker is open.
    const release = await holdSaves(page);
    const save = page.getByRole("button", { name: "Enregistrer", exact: true });
    await save.click();
    await expect(save).toBeDisabled();
    await page.getByRole("button", { name: "Modifier le logo" }).click();

    const picker = page.getByRole("button", { name: "Fichier", exact: true });
    await expect(picker).toBeVisible();

    release();

    // The button is back once the save is over.
    await expect(save).toBeEnabled();
    await expect(picker).toBeVisible();
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("shows the image picked during a save, even under the same name", async ({
  page,
}) => {
  const id = await createWithLogo("Logo-homonyme");
  const pick = () =>
    page.locator('input[type="file"]').setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: PNG_1PX,
    });
  const preview = page.getByRole("img", { name: "Logo" });

  try {
    await page.route(STORAGE_UPLOADS, route =>
      route.fulfill({ json: { Key: "logos/faux.png", Id: "faux" } }),
    );
    await page.goto(`/boardgames/${id}/edit`);
    await page.getByRole("button", { name: "Modifier le logo" }).click();
    await pick();
    await expect(preview).toBeVisible();
    const first = await preview.getAttribute("src");

    const release = await holdSaves(page);
    const save = page.getByRole("button", { name: "Enregistrer", exact: true });
    await save.click();
    await expect(save).toBeDisabled();
    await pick();
    await expect(preview).not.toHaveAttribute("src", String(first));
    const second = await preview.getAttribute("src");

    release();
    await expect(save).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "Fichier", exact: true }),
    ).toBeVisible();
    await expect(preview).toHaveAttribute("src", String(second));
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("leaves the saved logo alone when a new one was cut short", async ({
  page,
}) => {
  const id = await createWithLogo("Logo-coupe");

  try {
    // Never answered: the reload happens while the image is on its way.
    await page.route(STORAGE_UPLOADS, () => {});
    await page.goto(`/boardgames/${id}/edit`);
    await page.getByRole("button", { name: "Modifier le logo" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: PNG_1PX,
    });
    await expect(page.getByText("Envoi…")).toBeVisible();

    await page.reload();

    await expect(page.getByText(/Choisis l'image de nouveau/)).toBeVisible();
    await expectStoredLogoSaved(page, id);
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("leaves the saved logo alone when sending a new one failed", async ({
  page,
}) => {
  const id = await createWithLogo("Logo-echec");

  try {
    await page.route(STORAGE_UPLOADS, route => route.abort());
    await page.goto(`/boardgames/${id}/edit`);
    await page.getByRole("button", { name: "Modifier le logo" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: PNG_1PX,
    });
    await expect(page.getByText("Envoi du logo impossible.")).toBeVisible();

    await page.reload();

    await expect(page.getByText(/Choisis l'image de nouveau/)).toBeVisible();
    await expectStoredLogoSaved(page, id);
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("keeps what was typed while the form was saving", async ({ page }) => {
  const id = await createWithLogo("Saisie-pendant");
  const rounds = page.getByLabel("Nombre de tours (vide = illimité)");

  try {
    await page.goto(`/boardgames/${id}/edit`);
    await rounds.fill("12");

    const release = await holdSaves(page);
    const save = page.getByRole("button", { name: "Enregistrer", exact: true });
    await save.click();
    await expect(save).toBeDisabled();
    await rounds.fill("14");
    release();
    await expect(save).toBeEnabled();

    await page.reload();

    await expect(rounds).toHaveValue("14");
    await expect(resumedNotice(page)).toBeVisible();
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("drops an upload still under way when the logo change is cancelled", async ({
  page,
}) => {
  const id = await createWithLogo("Logo-envoi");

  try {
    // Hold the upload until the change is cancelled, then answer it as Storage
    // would — faked, so the test leaves no file behind in the bucket.
    let release = () => {};
    const released = new Promise<void>(resolve => {
      release = resolve;
    });
    await page.route(STORAGE_UPLOADS, async route => {
      await released;
      await route.fulfill({ json: { Key: "logos/annule.png", Id: "annule" } });
    });

    await page.goto(`/boardgames/${id}/edit`);
    await page.getByRole("button", { name: "Modifier le logo" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: PNG_1PX,
    });
    await expect(page.getByText("Envoi…")).toBeVisible();

    const answered = page.waitForResponse(STORAGE_UPLOADS);
    await cancelLogoChange(page);
    release();
    await answered;

    await expectStoredLogoSaved(page, id);
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("uploads nothing from a clipboard read answered after the cancel", async ({
  page,
}) => {
  const id = await createWithLogo("Logo-collage");
  let uploads = 0;

  try {
    await page.route(STORAGE_UPLOADS, async route => {
      uploads += 1;
      await route.fulfill({ json: { Key: "logos/annule.png", Id: "annule" } });
    });
    await holdClipboard(page);

    await page.goto(`/boardgames/${id}/edit`);
    await page.getByRole("button", { name: "Modifier le logo" }).click();
    await page.getByRole("button", { name: "Coller", exact: true }).click();
    await page
      .getByRole("button", { name: "Coller depuis le presse-papier" })
      .click();
    await cancelLogoChange(page);
    await allowClipboard(page);

    await expectStoredLogoSaved(page, id);

    expect(uploads).toBe(0);
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("keeps the image pasted while a clipboard read was waiting", async ({
  page,
}) => {
  const id = await createWithLogo("Logo-double-collage");
  let uploads = 0;

  try {
    await page.route(STORAGE_UPLOADS, async route => {
      // The preview then reads the same address: only the sending counts.
      uploads += route.request().method() === "POST" ? 1 : 0;
      await route.fulfill({ json: { Key: "logos/colle.png", Id: "colle" } });
    });
    await holdClipboard(page);

    await page.goto(`/boardgames/${id}/edit`);
    await page.getByRole("button", { name: "Modifier le logo" }).click();
    await page.getByRole("button", { name: "Coller", exact: true }).click();
    await page
      .getByRole("button", { name: "Coller depuis le presse-papier" })
      .click();
    await page.getByLabel("Zone de collage du logo").evaluate(zone => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(
        new File(["logo"], "logo.png", { type: "image/png" }),
      );
      zone.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true }),
      );
    });
    await expect(page.getByRole("img", { name: "Logo" })).toBeVisible();

    await allowClipboard(page);
    await page
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    await expect(page.getByText("Enregistré ✓")).toBeVisible();

    expect(uploads).toBe(1);
  } finally {
    await adminClient().from("boardgames").delete().eq("id", id);
  }
});

test("still checks a link when its own source is pressed again", async ({
  page,
}) => {
  const link = "https://cdn.example.com/lien.png";
  await page.route(link, route =>
    route.fulfill({
      contentType: "image/png",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: PNG_1PX,
    }),
  );

  await page.goto("/boardgames");
  await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
  const source = page.getByRole("button", { name: "URL", exact: true });
  await source.click();
  await page.getByLabel("URL du logo (PNG ou JPEG)").fill(link);
  await source.click();

  await expect(page.getByRole("img", { name: "Logo" })).toBeVisible();
});

test.describe("on a phone-sized screen", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("keeps the team formats and the score sheet within the screen width", async ({
    page,
  }) => {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill("E2E Largeur");
    await page.getByLabel("Ce jeu se joue avec des points").check();
    await page.getByLabel("Décompte des points").selectOption("categories");
    await page.getByLabel("Se joue par équipes").check();
    await page.getByRole("button", { name: "+ Format", exact: true }).click();
    await page.getByText("Détail des catégories", { exact: true }).click();
    await page.getByRole("button", { name: "+ Champ", exact: true }).click();
    await page.getByPlaceholder("Nom du champ").fill("Pommes de pin");
    await page.getByRole("button", { name: "+ Section" }).click();
    await page.getByPlaceholder("Nom de la section").fill("Cartes");
    await page.getByRole("button", { name: "+ Champ dans la section" }).click();
    await page.getByPlaceholder("Nom du champ").last().fill("Soleil");

    await expect(
      page.getByLabel("Rappel en mode équipe").first(),
    ).toBeVisible();

    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));

    expect(widths.scroll).toBeLessThanOrEqual(widths.inner);
  });
});

test("declares a team format and a team note", async ({ page }) => {
  const name = `E2E Equipe ${Date.now().toString(36)}`;

  try {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill(name);
    await page.getByLabel("Ce jeu se joue avec des points").check();
    await page.getByLabel("Décompte des points").selectOption("categories");
    await page.getByText("Détail des catégories", { exact: true }).click();
    await page.getByRole("button", { name: "+ Champ", exact: true }).click();
    await page.getByPlaceholder("Nom du champ").fill("Colonne gauche");
    // A game never played in teams has no use for a team reminder.
    await expect(page.getByLabel("Rappel en mode équipe")).toHaveCount(0);
    await page.getByLabel("Se joue par équipes").check();
    await page
      .getByLabel("Rappel en mode équipe")
      .fill("Plateau du coéquipier");

    await page.getByRole("button", { name: "+ Champ", exact: true }).click();
    await page.getByPlaceholder("Nom du champ").last().fill("Bonus");
    await page.getByLabel("Rappel en mode équipe").last().fill("   ");
    await page.getByRole("button", { name: "+ Section" }).click();
    await page.getByPlaceholder("Nom de la section").fill("Cartes");
    await page.getByRole("button", { name: "+ Champ dans la section" }).click();
    await page.getByPlaceholder("Nom du champ").last().fill("Soleil");
    await page
      .getByLabel("Rappel en mode équipe")
      .nth(2)
      .fill("Note de section");
    await page
      .getByLabel("Rappel en mode équipe")
      .nth(3)
      .fill("Note de champ en section");

    await page.getByLabel("Joueurs", { exact: true }).fill("4");
    await page.getByLabel("Équipes", { exact: true }).fill("3");
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(
      page.getByText("Les équipes doivent être de même taille (au moins 2)."),
    ).toBeVisible();
    // 2 players in 2 teams is not a team mode.
    await page.getByLabel("Joueurs", { exact: true }).fill("2");
    await page.getByLabel("Équipes", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(
      page.getByText("Les équipes doivent être de même taille (au moins 2)."),
    ).toBeVisible();
    await page.getByLabel("Joueurs", { exact: true }).fill("4");
    await page
      .getByLabel("Coéquipiers en alternance autour de la table")
      .check();
    // A second format for the same player count would never be offered.
    await page.getByRole("button", { name: "+ Format", exact: true }).click();
    await page.getByLabel("Joueurs", { exact: true }).last().fill("4");
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(
      page.getByText(
        "Un seul format par nombre de joueurs : il y en a deux pour 4 joueurs.",
      ),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Supprimer ce format", exact: true })
      .last()
      .click();
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    const saved = async () =>
      (
        await adminClient()
          .from("boardgames")
          .select("team_formats")
          .eq("name", name)
          .single()
      ).data?.team_formats;
    expect(await saved()).toEqual([
      { players: 4, teams: 2, alternateSeats: true },
    ]);

    // The whitespace-only note left no key in the stored sheet.
    const { data: row } = await adminClient()
      .from("boardgames")
      .select("scoring")
      .eq("name", name)
      .single();
    const sheet = row?.scoring?.sheet as Array<Record<string, unknown>>;
    expect(sheet).toHaveLength(3);
    expect(sheet[0].teamNote).toBe("Plateau du coéquipier");
    expect("teamNote" in sheet[1]).toBe(false);
    expect(sheet[2].teamNote).toBe("Note de section");
    const inner = sheet[2].categories as Array<Record<string, unknown>>;
    expect(inner[0].teamNote).toBe("Note de champ en section");

    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByLabel("Se joue par équipes")).toBeChecked();
    await expect(page.getByLabel("Joueurs", { exact: true })).toHaveValue("4");
    await expect(page.getByLabel("Équipes", { exact: true })).toHaveValue("2");
    await expect(
      page.getByLabel("Coéquipiers en alternance autour de la table"),
    ).toBeChecked();
    await page.getByText("Détail des catégories", { exact: true }).click();
    const notes = page.getByLabel("Rappel en mode équipe");
    await expect(notes).toHaveCount(4);
    await expect(notes.nth(0)).toHaveValue("Plateau du coéquipier");
    // A whitespace-only note left no key behind.
    await expect(notes.nth(1)).toHaveValue("");
    await expect(notes.nth(2)).toHaveValue("Note de section");
    await expect(notes.nth(3)).toHaveValue("Note de champ en section");

    await page.getByLabel("Se joue par équipes").uncheck();
    await expect(notes).toHaveCount(0);
    await page
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    await expect(page.getByText("Enregistré ✓")).toBeVisible();
    expect(await saved()).toBeNull();
    // Hidden, not dropped: the notes stay on the sheet.
    const { data: kept } = await adminClient()
      .from("boardgames")
      .select("scoring")
      .eq("name", name)
      .single();
    const keptSheet = (kept?.scoring?.sheet ?? []) as Array<
      Record<string, unknown>
    >;
    expect(keptSheet[0]?.teamNote).toBe("Plateau du coéquipier");

    // Checked but with every format removed saves null as well.
    await page.getByLabel("Se joue par équipes").check();
    await page.getByRole("button", { name: "Supprimer ce format" }).click();
    await page
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    // « Enregistré » may still be the first save's: the draft going is this
    // one's, and a reload before it would bring the ticked box back.
    await expect.poll(() => draftKeys(page)).toEqual([]);
    expect(await saved()).toBeNull();
    await page.reload();
    await expect(page.getByLabel("Se joue par équipes")).not.toBeChecked();
  } finally {
    await adminClient().from("boardgames").delete().eq("name", name);
  }
});

test("keeps a game's uneven, teams-only format through the editor", async ({
  page,
}) => {
  const name = `E2E Inégales ${Date.now().toString(36)}`;
  const uneven = page.getByLabel("Équipes de tailles différentes");
  const alternate = page.getByLabel(
    "Coéquipiers en alternance autour de la table",
  );
  const teamsOnly = page.getByLabel("Toujours par équipes");

  async function saved() {
    const { data } = await adminClient()
      .from("boardgames")
      .select("team_formats, tags")
      .eq("name", name)
      .single();

    return data;
  }

  try {
    await page.goto("/boardgames");
    await page.getByRole("link", { name: "+ Ajouter un jeu" }).click();
    await page.getByLabel("Nom du jeu").fill(name);
    await page.getByLabel("Se joue par équipes").check();
    await page.getByLabel("Joueurs", { exact: true }).fill("3");
    await page.getByLabel("Jusqu'à", { exact: true }).fill("12");
    await alternate.check();

    // Uneven teams can't sit turn about: the choice goes, and is given up.
    await uneven.check();
    await expect(alternate).toHaveCount(0);
    await teamsOnly.check();
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(
      page.getByText("Au moins 2 joueurs par équipe."),
    ).toBeVisible();

    await page.getByLabel("Joueurs", { exact: true }).fill("4");
    await page.getByRole("button", { name: "Ajouter" }).click();
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

    const format = [
      {
        players: 4,
        maxPlayers: 12,
        teams: 2,
        alternateSeats: false,
        uneven: true,
        teamsOnly: true,
      },
    ];

    expect((await saved())?.team_formats).toEqual(format);

    // Saving the game for something else leaves the format as it was.
    await page.getByRole("link", { name, exact: true }).click();
    await expect(uneven).toBeChecked();
    await expect(teamsOnly).toBeChecked();
    await expect(page.getByLabel("Jusqu'à", { exact: true })).toHaveValue("12");
    await page.getByLabel("Tags").fill("mots");
    await page
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    await expect.poll(async () => (await saved())?.tags).toEqual(["mots"]);
    expect((await saved())?.team_formats).toEqual(format);
  } finally {
    await adminClient().from("boardgames").delete().eq("name", name);
  }
});
