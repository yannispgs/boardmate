import { loginViaOtp, uniqueEmail } from "./utils/auth";
import {
  adminClient,
  CATAN_NAME,
  createAdminAccount,
  deleteFaqEntries,
  seedFaqEntries,
} from "./utils/supabase";
import { expect, type Page, test } from "./utils/test";

/**
 * What was typed survives a reload (full-suite only — untagged): the draft a
 * form keeps on the phone, on the idea box and the FAQ.
 */

const resumedNotice = (page: Page) =>
  page.getByText("Saisie reprise", { exact: true });

const draftKeys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(window.localStorage).filter(key =>
      key.startsWith("boardmate.draft."),
    ),
  );

/** « Effacer » on the notice, then in the dialog asking to confirm it. */
async function eraseResumed(page: Page) {
  await page.getByRole("button", { name: "Effacer", exact: true }).click();

  const dialog = page.getByRole("dialog").filter({
    hasText: "Effacer la saisie reprise ?",
  });

  await dialog.getByRole("button", { name: "Effacer", exact: true }).click();

  await expect(dialog).toHaveCount(0);
}

test("resumes a half-written idea, until it is erased", async ({ page }) => {
  await page.goto("/feedback");
  const box = page.getByLabel("Votre retour");

  await box.fill("E2E idée à moitié écrite");
  await expect(resumedNotice(page)).toHaveCount(0);

  await page.reload();

  await expect(box).toHaveValue("E2E idée à moitié écrite");
  await expect(resumedNotice(page)).toBeVisible();

  await eraseResumed(page);

  await expect(box).toHaveValue("");
  await expect(resumedNotice(page)).toHaveCount(0);

  await page.reload();

  await expect(box).toBeVisible();
  await expect(box).toHaveValue("");
  await expect(resumedNotice(page)).toHaveCount(0);
});

test("keeps nothing of an idea once sent", async ({ page }) => {
  const message = `E2E idée envoyée ${Date.now()}`;

  try {
    await page.goto("/feedback");
    const box = page.getByLabel("Votre retour");

    await box.fill(message);
    // Resumed first, so sending has a notice to take down too.
    await page.reload();
    await expect(resumedNotice(page)).toBeVisible();

    await page.getByRole("button", { name: "Envoyer" }).click();

    await expect(page.getByText("Merci, c'est noté !")).toBeVisible();
    await expect(resumedNotice(page)).toHaveCount(0);
    await expect.poll(() => draftKeys(page)).toEqual([]);

    await page.reload();

    await expect(box).toHaveValue("");
    await expect(resumedNotice(page)).toHaveCount(0);
  } finally {
    await adminClient().from("feedback").delete().eq("message", message);
  }
});

test("resumes a new question in the section it was written in", async ({
  page,
}) => {
  const asked = "E2E Peut-on échanger après avoir construit ?";
  const heading = page.getByRole("heading", {
    name: `Nouvelle question · ${CATAN_NAME}`,
  });
  const add = page.getByRole("button", { name: "+ Ajouter" });
  const question = page.getByLabel("Question", { exact: true });
  const answer = page.getByLabel("Réponse", { exact: true });

  await page.goto("/faq");
  await page.getByRole("button", { name: CATAN_NAME, exact: true }).click();
  await add.click();
  await question.fill(asked);
  await answer.fill("Oui.");

  // The screen reopens on Boardmate's own section: the draft brings Catan back.
  await page.reload();
  await add.click();

  await expect(heading).toBeVisible();
  await expect(question).toHaveValue(asked);
  await expect(answer).toHaveValue("Oui.");
  await expect(resumedNotice(page)).toBeVisible();

  // « Annuler » is not leaving: nothing comes back after it.
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await add.click();

  await expect(question).toHaveValue("");
  await expect(resumedNotice(page)).toHaveCount(0);
  expect(await draftKeys(page)).toEqual([]);
});

test("warns when a resumed question changed meanwhile", async ({ page }) => {
  const before = "E2E Le voleur bloque-t-il un port ?";
  const after = "E2E Le voleur bloque-t-il un port voisin ?";
  await seedFaqEntries([{ question: before, answer: "Non.", scope: "app" }]);

  const card = (text: string) =>
    page.getByRole("listitem").filter({ hasText: text });
  const edit = async (text: string) => {
    await card(text).getByText(text).click();
    await card(text).getByRole("button", { name: "Modifier" }).click();
  };
  const question = page.getByLabel("Question", { exact: true });
  const answer = page.getByLabel("Réponse", { exact: true });

  try {
    await page.goto("/faq");
    await edit(before);
    await answer.fill("Non, jamais.");

    const { error } = await adminClient()
      .from("faq_entries")
      .update({ question: after, answer: "Non, pas un port." })
      .eq("question", before);

    expect(error).toBeNull();

    await page.reload();
    await edit(after);

    // The touched field is resumed, the other one takes what it is now.
    await expect(answer).toHaveValue("Non, jamais.");
    await expect(question).toHaveValue(after);
    await expect(
      page.getByText(
        "Ces informations ont changé depuis : vérifie avant d'enregistrer.",
      ),
    ).toBeVisible();

    await page.getByRole("button", { name: "Enregistrer" }).click();

    await expect(question).toHaveCount(0);
    expect(await draftKeys(page)).toEqual([]);
  } finally {
    await deleteFaqEntries([before, after]);
  }
});

test("signing out leaves no draft on the phone", async ({ browser }) => {
  // Its own account: signing out would end the session the suite shares.
  const email = uniqueEmail("e2e-draft");
  await createAdminAccount(email);
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });

  try {
    const page = await context.newPage();
    await loginViaOtp(page, email, { asAdmin: false });

    await page.goto("/feedback");
    await page.getByLabel("Votre retour").fill("E2E idée jamais envoyée");
    await expect.poll(() => draftKeys(page)).toHaveLength(1);

    await page.getByRole("button", { name: "Plus", exact: true }).click();
    await page.getByRole("button", { name: "Se déconnecter" }).click();

    await expect(page).toHaveURL(/\/login/);
    expect(await draftKeys(page)).toEqual([]);
  } finally {
    await context.close();
  }
});
