import { openScoreSheet } from "./utils/end-of-game";
import { confirmLaunch } from "./utils/funnel";
import {
  adminClient,
  CATAN_NAME,
  dropSeeded,
  seedPlayers,
} from "./utils/supabase";
import { expect, type Locator, type Page, test } from "./utils/test";

/**
 * A page left open through a release (full-suite only — untagged): it says so
 * above everything else, and offers to reload. The server is the built app, so
 * the page was built from `e2e-build` (playwright.config.ts); another release
 * is played by answering for `/api/version`.
 */

const VERSION = "**/api/version";
const NARROW = { width: 320, height: 568 };

const banner = (page: Page) => page.locator("[data-update-banner]");
const offline = (page: Page) => page.locator("[data-offline-banner]");
const reload = (page: Page) =>
  page.getByRole("button", { name: "Recharger", exact: true });

const released = (page: Page) =>
  page.route(VERSION, route =>
    route.fulfill({ json: { version: "next-build" } }),
  );

/** What coming back to the app does: the page asks which version is served. */
const comeBack = (page: Page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

/**
 * Comes back until the page has had an answer: it only listens once it has
 * hydrated.
 */
async function askVersion(page: Page): Promise<void> {
  let answered = false;

  void page.waitForResponse(VERSION).then(() => {
    answered = true;
  });

  await expect
    .poll(async () => {
      await comeBack(page);

      return answered;
    })
    .toBe(true);
}

async function showBanner(page: Page): Promise<void> {
  await askVersion(page);
  await expect(banner(page)).toBeVisible();
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();

  expect(box).not.toBeNull();

  return box as NonNullable<typeof box>;
}

/** How far the banner's text spills out of the room reserved for it. */
const spill = (page: Page) =>
  banner(page).evaluate(node => node.scrollHeight - node.clientHeight);

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("says so on the login page, and reloads on « Recharger »", async ({
    page,
  }) => {
    await released(page);
    await page.goto("/login");
    await showBanner(page);

    await expect(banner(page)).toContainText(
      "Une nouvelle version est en ligne",
    );
    await expect(banner(page)).toContainText(
      "Copie ta saisie en cours, puis recharge : continuer ainsi peut provoquer des erreurs.",
    );

    // Gone with the old page, which is how the reload is told.
    await page.evaluate(() => {
      document.body.dataset.before = "reload";
    });
    await page.unroute(VERSION);
    await reload(page).click();

    await expect(page.locator("body[data-before]")).toHaveCount(0);
    await expect(banner(page)).toHaveCount(0);
  });

  test("names the commit it was built from, to anybody", async ({
    request,
  }) => {
    const response = await request.get("/api/version", { maxRedirects: 0 });

    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(await response.json()).toEqual({ version: "e2e-build" });
  });
});

test("says nothing while the version is the same or cannot be read", async ({
  page,
}) => {
  await page.goto("/");

  // Asked twice each time: the second question is only put once the first
  // answer has been read. The first round is the real server's.
  await askVersion(page);
  await askVersion(page);
  await expect(banner(page)).toHaveCount(0);

  await page.route(VERSION, route =>
    route.fulfill({ status: 500, json: { version: "next-build" } }),
  );
  await askVersion(page);
  await askVersion(page);
  await expect(banner(page)).toHaveCount(0);

  await page.unroute(VERSION);
  await page.route(VERSION, route =>
    route.fulfill({ contentType: "text/html", body: "<!DOCTYPE html>" }),
  );
  await askVersion(page);
  await askVersion(page);
  await expect(banner(page)).toHaveCount(0);
});

test("takes room above the screen and above an open sheet", async ({
  page,
}) => {
  await page.setViewportSize(NARROW);
  await released(page);
  await page.goto("/boardgames");
  await expect(page.getByText(CATAN_NAME, { exact: true })).toBeVisible();
  await showBanner(page);

  const said = await boxOf(banner(page));
  const heading = await boxOf(page.getByRole("heading", { level: 1 }).first());

  expect(said.y).toBe(0);
  expect(heading.y).toBeGreaterThanOrEqual(said.height);
  expect(await spill(page)).toBe(0);
  // The list gives the room up: the page itself still does not scroll.
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollHeight -
        document.documentElement.clientHeight,
    ),
  ).toBe(0);

  await page.getByRole("button", { name: "Plus", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Plus" });
  await expect(sheet).toBeVisible();
  expect((await boxOf(sheet)).y).toBeGreaterThanOrEqual(said.height);
});

test("goes above the offline banner, with nothing to reload offline", async ({
  page,
  context,
}) => {
  await page.setViewportSize(NARROW);
  await released(page);
  await page.goto("/");
  await showBanner(page);
  await expect(reload(page)).toBeEnabled();

  await context.setOffline(true);
  await expect(offline(page)).toBeVisible();
  await expect(reload(page)).toBeDisabled();

  const said = await boxOf(banner(page));
  const lost = await boxOf(offline(page));

  expect(said.y).toBe(0);
  expect(lost.y).toBe(said.height);

  await context.setOffline(false);
  await expect(reload(page)).toBeEnabled();
});

test("goes above the simulated view too", async ({ page, context }) => {
  const admin = adminClient();
  const label = `Observateur ${Date.now().toString(36)}`;
  const { data: role } = await admin
    .from("roles")
    .insert({ key: `observateur-${Date.now().toString(36)}`, label })
    .select("id")
    .single();
  const roleId = role?.id as string;

  try {
    await admin
      .from("role_permissions")
      .insert({ role_id: roleId, permission_key: "games.read" });

    await page.setViewportSize(NARROW);
    await released(page);
    await page.goto("/admin");
    await page.getByRole("button", { name: "Rôles" }).click();

    const panel = page.getByTestId("role-simulation");
    await panel.getByRole("button", { name: label }).click();
    await panel.getByRole("button", { name: "Lancer la vue simulée" }).click();

    const simulated = page.getByText(/Vue simulée/);
    await expect(simulated).toBeVisible();
    await showBanner(page);
    await context.setOffline(true);
    await expect(offline(page)).toBeVisible();

    const said = await boxOf(banner(page));
    const lost = await boxOf(offline(page));
    const view = await boxOf(simulated);

    expect(said.y).toBe(0);
    expect(lost.y).toBe(said.height);
    expect(view.y).toBeGreaterThanOrEqual(lost.y + lost.height);

    await context.setOffline(false);
  } finally {
    // Before the role, and unconditionally: a view left running would follow
    // the shared session into every scenario that comes after this one.
    await admin
      .from("permission_simulations")
      .delete()
      .not("user_id", "is", null);
    await admin.from("roles").delete().eq("id", roleId);
  }
});

test("shows above the open count sheet, and says what reloading costs there", async ({
  page,
}) => {
  const admin = adminClient();
  const players = await seedPlayers(2);
  const gameName = `E2E Update ${Date.now().toString(36)}`;
  let boardgameId: string | null = null;
  let gameId: string | null = null;

  try {
    // A Cascadia clone with no round limit: its scoresheet, a modal, is
    // reachable at once.
    const { data: cascadia } = await admin
      .from("boardgames")
      .select("scoring")
      .eq("name", "Cascadia")
      .single();
    boardgameId =
      (
        await admin
          .from("boardgames")
          .insert({
            name: gameName,
            min_players: 1,
            max_players: 4,
            scoring: cascadia?.scoring,
            round_limit: null,
          })
          .select("id")
          .single()
      ).data?.id ?? null;

    await page.setViewportSize(NARROW);
    await released(page);
    await page.goto("/games/new");
    await page.getByRole("button", { name: gameName, exact: true }).click();
    await page
      .getByRole("button", { name: "Sans configuration", exact: true })
      .click();

    for (const name of players) {
      await page.getByRole("button", { name, exact: true }).click();
    }

    await page.getByRole("button", { name: "Continuer →" }).click();
    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmLaunch(page);

    await openScoreSheet(page, "Compter les points");
    const sheet = page.getByRole("dialog", { name: "Comptage des points" });
    await expect(sheet).toBeVisible();
    await showBanner(page);

    await expect(banner(page)).toContainText(
      "Note les scores déjà saisis, puis recharge : continuer ainsi peut provoquer des erreurs.",
    );

    // The banner over the sheet, and the sheet whole below it: its header and
    // its button are still within reach.
    const said = await boxOf(banner(page));
    const title = await boxOf(sheet.getByText("Comptage des points"));
    const submit = await boxOf(
      sheet.getByRole("button", { name: "Total final" }),
    );

    expect(said.y).toBe(0);
    expect(await spill(page)).toBe(0);
    expect(title.y).toBeGreaterThanOrEqual(said.height);
    expect(submit.y + submit.height).toBeLessThanOrEqual(NARROW.height);

    // Reloading still asks first, as it does without the banner; declined,
    // the sheet is where it was.
    const asked = page.waitForEvent("dialog");
    const pressed = reload(page).click();
    const question = await asked;

    expect(question.type()).toBe("beforeunload");
    await question.dismiss();
    await pressed;
    await expect(sheet).toBeVisible();

    // The sheet shut, the count given back: the banner says so again.
    await sheet.getByRole("button", { name: "Fermer" }).click();
    await expect(banner(page)).toContainText("Copie ta saisie en cours");
  } finally {
    await dropSeeded(admin, {
      games: [gameId],
      boardgames: [boardgameId],
      playerNames: players,
    });
  }
});
