import { showAdminTab } from "./utils/admin";
import { draftKeys, eraseResumed, resumedNotice } from "./utils/draft";
import { funnelToPlay } from "./utils/funnel";
import {
  adminClient,
  CATAN_ID,
  CATAN_MIN_PLAYERS,
  CATAN_NAME,
  deleteConfigs,
  seedBoardgame,
  seedPlayers,
} from "./utils/supabase";
import { expect, test } from "./utils/test";

/**
 * What is typed in the catalogue and administration forms survives a reload
 * (full-suite only — untagged).
 */

const stamp = () => Date.now().toString(36);

test("resumes a game sheet being edited, until it is saved", async ({
  page,
}) => {
  const admin = adminClient();
  const name = `E2E Brouillon ${stamp()}`;
  const id = await seedBoardgame(admin, { name });
  const title = page.getByLabel("Nom du jeu");
  const rounds = page.getByLabel("Nombre de tours (vide = illimité)");
  const save = page.getByRole("button", { name: "Enregistrer", exact: true });

  try {
    await page.goto(`/boardgames/${id}/edit`);
    await title.fill(`${name} v2`);
    await rounds.fill("12");
    await expect(resumedNotice(page)).toHaveCount(0);

    await page.reload();

    await expect(title).toHaveValue(`${name} v2`);
    await expect(rounds).toHaveValue("12");
    await expect(resumedNotice(page)).toBeVisible();

    // « Effacer » puts the sheet back as it is stored.
    await eraseResumed(page);
    await expect(title).toHaveValue(name);
    await expect(rounds).toHaveValue("");

    await rounds.fill("12");
    await save.click();

    await expect(page.getByText("Enregistré ✓")).toBeVisible();
    expect(await draftKeys(page)).toEqual([]);

    // The sheet stays open: what is typed next is measured against the saved
    // one, and does not read as changed elsewhere.
    await rounds.fill("14");
    await page.reload();

    await expect(rounds).toHaveValue("14");
    await expect(resumedNotice(page)).toBeVisible();
    await expect(page.getByText(/ont changé depuis/)).toHaveCount(0);
  } finally {
    await admin.from("boardgames").delete().eq("id", id);
  }
});

test("asks for a logo again when its upload was cut short", async ({
  page,
}) => {
  const name = `E2E Logo brouillon ${stamp()}`;
  const title = page.getByLabel("Nom du jeu");
  const unsent = page.getByText(
    "Choisis l'image de nouveau : son envoi n'a pas abouti.",
  );

  // Never answered: the reload happens while the image is on its way.
  await page.route("**/storage/v1/object/**", () => {});
  await page.goto("/boardgames/new");
  // Until the page has hydrated, what is typed is thrown away.
  await expect(async () => {
    await title.fill("");
    await title.fill(name);
    expect(await draftKeys(page)).toHaveLength(1);
  }).toPass();
  await page.locator('input[type="file"]').setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from("logo"),
  });
  await expect(page.getByText("logo.png")).toBeVisible();
  await expect(unsent).toHaveCount(0);

  await page.reload();

  await expect(title).toHaveValue(name);
  await expect(unsent).toBeVisible();

  // « Annuler » leaves nothing behind.
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(page).toHaveURL(/\/boardgames$/);
  expect(await draftKeys(page)).toEqual([]);
});

test("resumes a scenario map being painted, until it is left", async ({
  page,
}) => {
  const create = page.getByRole("button", { name: "+ Créer un scénario" });
  const name = page.getByLabel("Nom du scénario");
  const plan = page.getByRole("img", { name: "Plan du scénario" });
  const painted = plan.locator("text");

  await page.goto(`/boardgames/${CATAN_ID}/extensions`);
  await create.click();
  // A blank map writes on its fixed sea only: a painted space writes its zone.
  await expect(plan).toBeVisible();
  const blank = await painted.count();
  await name.fill("E2E archipel");
  await page.getByRole("button", { name: "+ Zone" }).click();
  await plan.locator("polygon").nth(8).click();
  await expect(painted).toHaveCount(blank + 1);

  await page.reload();
  await create.click();

  await expect(name).toHaveValue("E2E archipel");
  await expect(painted).toHaveCount(blank + 1);
  await expect(resumedNotice(page)).toBeVisible();

  // A resumed map counts as unsaved: leaving asks, and then forgets it.
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Quitter" })
    .click();
  await create.click();

  await expect(name).toHaveValue("");
  await expect(painted).toHaveCount(blank);
  await expect(resumedNotice(page)).toHaveCount(0);
  expect(await draftKeys(page)).toEqual([]);
});

test("resumes a configuration being written, until it is created", async ({
  page,
}) => {
  const config = `E2E Config brouillon ${stamp()}`;
  const add = page.getByRole("button", { name: "+ Nouvelle configuration" });
  const name = page.getByPlaceholder("ex. Partie rapide");
  const points = page.locator("#pointsToWin");
  const harbour = page.getByRole("checkbox", { name: /Maître du port/ });

  try {
    await page.goto(`/boardgames/${CATAN_ID}/edit`);
    await add.click();
    await name.fill(config);
    await points.fill("12");
    await harbour.check();

    await page.reload();
    await add.click();

    await expect(name).toHaveValue(config);
    await expect(points).toHaveValue("12");
    await expect(harbour).toBeChecked();
    await expect(resumedNotice(page)).toBeVisible();

    await page.getByRole("button", { name: "Créer" }).click();

    await expect(page.getByText(config, { exact: true })).toBeVisible();
    expect(await draftKeys(page)).toEqual([]);
  } finally {
    await deleteConfigs([config]);
  }
});

test("resumes a role with the rights ticked, until it is saved", async ({
  page,
}) => {
  const label = `Brouillon ${stamp()}`;
  const open = async () => {
    await showAdminTab(page, "Rôles");
    await page.getByRole("button", { name: "Nouveau rôle" }).click();
  };
  const editor = page.getByRole("dialog", { name: "Nouveau rôle" });
  const name = editor.getByLabel("Nom du rôle");
  const right = editor.getByRole("checkbox", {
    name: "faq.read",
    exact: true,
  });

  try {
    await page.goto("/admin");
    await open();
    await name.fill(label);
    await right.check();

    await page.reload();
    await open();

    await expect(name).toHaveValue(label);
    await expect(right).toBeChecked();
    await expect(resumedNotice(page)).toBeVisible();

    await editor.getByRole("button", { name: "Enregistrer" }).click();
    await page
      .getByRole("dialog")
      .filter({ hasText: /Créer le rôle/ })
      .getByRole("button", { name: "Enregistrer" })
      .click();

    await expect(
      page.getByRole("listitem").filter({ hasText: label }).first(),
    ).toBeVisible();
    await expect(editor).toHaveCount(0);
    expect(await draftKeys(page)).toEqual([]);
  } finally {
    await adminClient().from("roles").delete().eq("label", label);
  }
});

test("resumes a player's name, until the form is cancelled", async ({
  page,
}) => {
  const add = page.getByRole("button", { name: "+ Ajouter un joueur" });
  const name = page.getByLabel("Nom du joueur");

  await page.goto("/players");
  await add.click();
  await name.fill("E2E à moitié");

  await page.reload();
  await add.click();

  await expect(name).toHaveValue("E2E à moitié");
  await expect(resumedNotice(page)).toBeVisible();

  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await add.click();

  await expect(name).toHaveValue("");
  expect(await draftKeys(page)).toEqual([]);
});

test("resumes a question asked in play, until it is cancelled", async ({
  page,
}) => {
  const players = await seedPlayers(CATAN_MIN_PLAYERS);
  const admin = adminClient();
  const open = async () => {
    await page.getByRole("button", { name: "Ouvrir la FAQ" }).click();
    await page.getByRole("button", { name: "Ajouter une question" }).click();
  };
  const panel = page.getByRole("dialog", { name: "FAQ" });
  const question = panel.getByLabel("Question", { exact: true });
  let gameId = "";

  try {
    gameId = await funnelToPlay(page, players);
    await open();
    await question.fill("E2E Deux routes pour une ?");

    await page.reload();
    await open();

    await expect(question).toHaveValue("E2E Deux routes pour une ?");
    await expect(
      panel.getByRole("heading", {
        name: `Nouvelle question · ${CATAN_NAME}`,
      }),
    ).toBeVisible();
    await expect(resumedNotice(page)).toBeVisible();

    await panel.getByRole("button", { name: "Annuler", exact: true }).click();
    await panel.getByRole("button", { name: "Ajouter une question" }).click();

    await expect(question).toHaveValue("");
    await expect(resumedNotice(page)).toHaveCount(0);
    expect(await draftKeys(page)).toEqual([]);
  } finally {
    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }

    await admin.from("players").delete().in("name", players);
  }
});
