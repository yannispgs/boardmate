import { funnelToPlay } from "./utils/funnel";
import { loseAnswers, refusePartyReads } from "./utils/network";
import { clockSeconds, nudgeClock, pausedBadge } from "./utils/play-screen";
import {
  adminClient,
  CATAN_MIN_PLAYERS,
  CATAN_NAME,
  seedPlayers,
} from "./utils/supabase";
import { expect, type Page, test } from "./utils/test";

/**
 * A phone that loses the network at the table: it says so, a screen that could
 * not load heals on its own or on « Réessayer », and a party comes back as it
 * really stands — each turn counted once.
 *
 * A failed load is asked for with the reads refused rather than offline: a page
 * cannot be opened at all without the network.
 */

const GAME_READS = "**/rest/v1/games?*";
const TURN_WRITES = "rpc/advance_turn";
const PARTY_FAILED = "Impossible de charger la partie.";
const LIST_FAILED = "Impossible de charger les parties.";
const NEXT_FAILED = "Impossible de passer au tour suivant.";
const NOT_COUNTED = "La partie avait déjà changé : cet appui n'a pas compté.";

const banner = (page: Page) =>
  page.getByRole("status").filter({ hasText: "Hors connexion." });

/** Opens the list of parties with every read of it refused. */
async function openUnreadableList(page: Page): Promise<void> {
  await page.route(GAME_READS, route => route.abort());
  await page.goto("/games");
  await expect(page.getByText(LIST_FAILED)).toBeVisible();
}

/** What the books say of the party: the turn it is on, and those recorded. */
async function recorded(gameId: string) {
  const { data } = await adminClient()
    .from("games")
    .select("turn, game_turns(turn_no)")
    .eq("id", gameId)
    .single();

  return {
    turn: data?.turn,
    turns: (data?.game_turns ?? []).map(row => row.turn_no),
  };
}

/** The read of the whole party the play screen makes once back online. */
const partyRead = (page: Page, gameId: string) =>
  page.waitForResponse(
    response =>
      response.url().includes(`id=eq.${gameId}`) &&
      response.url().includes("config_templates"),
  );

/** Plays a scenario on a launched game of Catan, then clears it all away. */
async function onLaunchedGame(
  page: Page,
  scenario: (gameId: string, players: string[]) => Promise<void>,
): Promise<void> {
  const players = await seedPlayers(CATAN_MIN_PLAYERS);
  let gameId = "";

  try {
    gameId = await funnelToPlay(page, players);
    // The screen shows the first turn before the launch is saved and the party
    // read again. A scenario that writes to the database must not do it before
    // that read, which would bring its change to the screen.
    await expect(
      page.getByRole("button", { name: "Tour suivant →" }),
    ).toBeEnabled();
    await scenario(gameId, players);
  } finally {
    const admin = adminClient();

    if (gameId) {
      await admin.from("games").delete().eq("id", gameId);
    }

    await admin.from("players").delete().in("name", players);
  }
}

test("says the phone is offline, and stops when the network returns", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByText("Outils")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);

  await context.setOffline(true);
  await expect(banner(page)).toHaveText(
    "Hors connexion. Tes changements ne peuvent pas être enregistrés pour l'instant.",
  );

  await context.setOffline(false);
  await expect(banner(page)).toHaveCount(0);
});

test("takes room at the top rather than covering the screen", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/boardgames");
  await expect(page.getByText(CATAN_NAME, { exact: true })).toBeVisible();

  await context.setOffline(true);
  await expect(banner(page)).toBeVisible();

  const said = await banner(page).boundingBox();
  const heading = await page
    .getByRole("heading", { level: 1 })
    .first()
    .boundingBox();

  expect(said?.y).toBe(0);
  expect(heading?.y).toBeGreaterThanOrEqual(said?.height ?? Infinity);

  // The list gives the room up, so the page itself still does not scroll — and
  // the text holds in the banner, even on the narrowest phone.
  const spills = await page.evaluate(() => {
    const root = document.documentElement;
    const text = document.querySelector("[data-offline-banner]");

    return {
      page: root.scrollHeight - root.clientHeight,
      text: text === null ? null : text.scrollHeight - text.clientHeight,
    };
  });

  expect(spills).toEqual({ page: 0, text: 0 });
});

test("loads again on its own when the network returns", async ({
  page,
  context,
}) => {
  await openUnreadableList(page);

  await context.setOffline(true);
  await expect(banner(page)).toBeVisible();
  await page.unroute(GAME_READS);

  await context.setOffline(false);
  await expect(page.getByText(LIST_FAILED)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Réessayer" })).toHaveCount(0);
});

test("loads again on « Réessayer »", async ({ page }) => {
  await openUnreadableList(page);
  await page.unroute(GAME_READS);

  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByText(LIST_FAILED)).toHaveCount(0);
});

test("offers « Réessayer » on a party that could not be loaded", async ({
  page,
}) => {
  await onLaunchedGame(page, async () => {
    await page.route(GAME_READS, route => route.abort());
    await page.reload();
    await expect(page.getByText(PARTY_FAILED)).toBeVisible();

    await page.unroute(GAME_READS);
    await page.getByRole("button", { name: "Réessayer" }).click();
    await expect(
      page.getByRole("button", { name: "Tour suivant →" }),
    ).toBeVisible();
  });
});

test("counts once a turn that had to be played again after the network returned", async ({
  page,
  context,
}) => {
  await onLaunchedGame(page, async (gameId, players) => {
    const current = page.locator('[data-current="true"]');
    const before = await recorded(gameId);

    await context.setOffline(true);
    await page.getByRole("button", { name: "Tour suivant →" }).click();
    await expect(page.getByText(NEXT_FAILED)).toBeVisible();
    await expect(current).toContainText(players[0]);

    // Renamed meanwhile, so the screen shows when it has taken the read in.
    const renamed = `${players[1]}b`;

    await adminClient()
      .from("players")
      .update({ name: renamed })
      .eq("name", players[1]);
    players[1] = renamed;

    await context.setOffline(false);
    await expect(page.getByText(renamed)).not.toHaveCount(0);

    // Nothing was replayed behind the table's back, and the message still says
    // the turn is to be played again.
    await expect(banner(page)).toHaveCount(0);
    await expect(page.getByText(NEXT_FAILED)).toBeVisible();
    expect(await recorded(gameId)).toEqual(before);

    await page.getByRole("button", { name: "Tour suivant →" }).click();
    await expect(current).toContainText(players[1]);
    await expect(page.getByText(NEXT_FAILED)).toHaveCount(0);
    expect(await recorded(gameId)).toEqual({
      turn: (before.turn ?? 0) + 1,
      turns: [before.turn],
    });
  });
});

test("catches up with a turn that was recorded but whose answer was lost", async ({
  page,
  context,
}) => {
  await onLaunchedGame(page, async (gameId, players) => {
    const current = page.locator('[data-current="true"]');
    const before = await recorded(gameId);

    // The write reaches the database; the phone never hears back.
    const answerAgain = await loseAnswers(page, TURN_WRITES);

    await page.getByRole("button", { name: "Tour suivant →" }).click();
    await expect(page.getByText(NEXT_FAILED)).toBeVisible();
    await expect(current).toContainText(players[0]);
    await answerAgain();

    await context.setOffline(true);
    await expect(banner(page)).toBeVisible();
    await context.setOffline(false);

    // The turn did go through: the message would invite a second one.
    await expect(current).toContainText(players[1]);
    await expect(page.getByText(NEXT_FAILED)).toHaveCount(0);
    expect(await recorded(gameId)).toEqual({
      turn: (before.turn ?? 0) + 1,
      turns: [before.turn],
    });
  });
});

test("counts once a turn pressed again right after its answer was lost", async ({
  page,
}) => {
  await onLaunchedGame(page, async (gameId, players) => {
    const current = page.locator('[data-current="true"]');
    const before = await recorded(gameId);

    const answerAgain = await loseAnswers(page, TURN_WRITES);
    await page.getByRole("button", { name: "Tour suivant →" }).click();
    await expect(page.getByText(NEXT_FAILED)).toBeVisible();
    await expect(current).toContainText(players[0]);
    await answerAgain();

    // Still showing the turn it ended: the second press only catches up, and
    // says so.
    await page.getByRole("button", { name: "Tour suivant →" }).click();
    await expect(current).toContainText(players[1]);
    await expect(page.getByText(NEXT_FAILED)).toHaveCount(0);
    await expect(page.getByText(NOT_COUNTED)).toBeVisible();
    expect(await recorded(gameId)).toEqual({
      turn: (before.turn ?? 0) + 1,
      turns: [before.turn],
    });

    await page.getByRole("button", { name: "Tour suivant →" }).click();
    await expect(current).not.toContainText(players[1]);
    await expect(page.getByText(NOT_COUNTED)).toHaveCount(0);
  });
});

test("gives a failed press its time back, until the turn proves recorded", async ({
  page,
}) => {
  await onLaunchedGame(page, async (_gameId, players) => {
    const next = page.getByRole("button", { name: "Tour suivant →" });
    const full = await clockSeconds(page);

    await nudgeClock(page, ["Retirer 30 s"]);
    const answerAgain = await loseAnswers(page, TURN_WRITES);

    await next.click();
    await expect(page.getByText(NEXT_FAILED)).toBeVisible();
    // The turn is still being played, as long as it already was.
    expect(await clockSeconds(page)).toBeLessThanOrEqual(full - 30);
    await answerAgain();

    // It was in the books: the time since belongs to the next player.
    await next.click();
    await expect(page.locator('[data-current="true"]')).toContainText(
      players[1],
    );
    expect(await clockSeconds(page)).toBeGreaterThan(full - 30);
  });
});

test("takes a correction made after a failed press for the turn it ended", async ({
  page,
}) => {
  await onLaunchedGame(page, async (_gameId, players) => {
    const next = page.getByRole("button", { name: "Tour suivant →" });
    const full = await clockSeconds(page);
    const answerAgain = await loseAnswers(page, TURN_WRITES);

    await next.click();
    await expect(page.getByText(NEXT_FAILED)).toBeVisible();
    await answerAgain();
    await nudgeClock(page, ["Retirer 30 s"]);

    // Recorded all along: the next player does not pay for the correction.
    await next.click();
    await expect(page.locator('[data-current="true"]')).toContainText(
      players[1],
    );
    expect(await clockSeconds(page)).toBeGreaterThan(full - 30);
  });
});

test("keeps the next player's time when a turn recorded could not be read back", async ({
  page,
}) => {
  await onLaunchedGame(page, async (gameId, players) => {
    const current = page.locator('[data-current="true"]');
    const next = page.getByRole("button", { name: "Tour suivant →" });
    const full = await clockSeconds(page);
    const readAgain = await refusePartyReads(page, gameId);

    await next.click();
    await expect(page.getByText(PARTY_FAILED)).toBeVisible();
    await expect(current).toContainText(players[0]);
    await readAgain();

    // Already the next player's time, though the screen is behind.
    await nudgeClock(page, ["Retirer 30 s"]);
    await next.click();
    await expect(current).toContainText(players[1]);
    expect(await clockSeconds(page)).toBeLessThanOrEqual(full - 30);
  });
});

test("hands a turn back with its own time after a press that failed", async ({
  page,
}) => {
  await onLaunchedGame(page, async (gameId, players) => {
    const current = page.locator('[data-current="true"]');
    const next = page.getByRole("button", { name: "Tour suivant →" });
    const writes = `**/rest/v1/${TURN_WRITES}`;

    await next.click();
    await expect(current).toContainText(players[1]);
    // The turn as logged had run 20 s — set here rather than waited for.
    await adminClient()
      .from("game_turns")
      .update({ duration_s: 20 })
      .eq("game_id", gameId);

    const full = await clockSeconds(page);

    // The next one fails with 30 s on the clock, given back to it.
    await nudgeClock(page, ["Retirer 30 s"]);
    await page.route(writes, route => route.abort());
    await next.click();
    await expect(page.getByText(NEXT_FAILED)).toBeVisible();
    await page.unroute(writes);

    await page.getByRole("button", { name: "Tour précédent" }).hover();
    await page.mouse.down();
    await expect(current).toContainText(players[0]);
    await page.mouse.up();
    // Both, all of it that player's: nothing is taken off as already counted.
    expect(await clockSeconds(page)).toBeLessThanOrEqual(full - 50);
  });
});

test("refuses to stop a party from a phone that is behind", async ({
  page,
}) => {
  await onLaunchedGame(page, async gameId => {
    const { turn } = await recorded(gameId);

    // Played on from another phone.
    await adminClient()
      .from("games")
      .update({ turn: (turn ?? 0) + 1 })
      .eq("id", gameId);

    await page
      .getByRole("button", { name: "Terminer la partie", exact: true })
      .click();
    await page.getByRole("button", { name: "Terminer", exact: true }).click();
    await expect(page.getByText(NOT_COUNTED)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Tour suivant →" }),
    ).toBeVisible();

    const { data } = await adminClient()
      .from("games")
      .select("status")
      .eq("id", gameId)
      .single();

    expect(data?.status).toBe("ongoing");
  });
});

test("logs once a roll tapped again after its answer was lost", async ({
  page,
}) => {
  await onLaunchedGame(page, async gameId => {
    const eight = page.getByRole("button", { name: "Lancer de 8" });
    const answerAgain = await loseAnswers(page, "dice_rolls*");

    await eight.click();
    await expect(
      page.getByText("Impossible d'enregistrer le lancer."),
    ).toBeVisible();
    // Off the log, which is what tells the table to tap it again.
    await expect(eight.getByText("1", { exact: true })).toHaveCount(0);
    await answerAgain();

    const saved = page.waitForResponse(/\/rest\/v1\/dice_rolls/);

    await eight.click();
    expect((await saved).ok()).toBe(true);
    await expect(eight.getByText("1", { exact: true })).toBeVisible();
    // Left up, the message would have it tapped a third time.
    await expect(
      page.getByText("Impossible d'enregistrer le lancer."),
    ).toHaveCount(0);

    const { data } = await adminClient()
      .from("dice_rolls")
      .select("value")
      .eq("game_id", gameId);

    expect(data).toEqual([{ value: 8 }]);
  });
});

test("leaves the clock and what is being typed alone when the network returns", async ({
  page,
  context,
}) => {
  await onLaunchedGame(page, async gameId => {
    await page.getByRole("button", { name: "Mettre en pause" }).click();
    await expect(pausedBadge(page)).toBeVisible();

    await page.getByRole("button", { name: "Réglages du minuteur" }).click();

    const typed = page
      .getByRole("dialog", { name: "Réglages du minuteur" })
      .getByLabel("Durée du 1ᵉʳ tour");

    await typed.fill("123");
    await context.setOffline(true);
    await expect(banner(page)).toBeVisible();

    const read = partyRead(page, gameId);

    await context.setOffline(false);
    await read;
    await expect(banner(page)).toHaveCount(0);
    await expect(typed).toHaveValue("123");

    await page.getByRole("button", { name: "Annuler" }).click();
    await expect(pausedBadge(page)).toBeVisible();
  });
});

test("never offers to define a configuration that was not read", async ({
  page,
}) => {
  const TEMPLATE_READS = "**/rest/v1/config_templates?*";
  const { data } = await adminClient()
    .from("boardgames")
    .select("id")
    .eq("name", CATAN_NAME)
    .single();
  const define = page.getByRole("button", { name: "Définir la configuration" });
  const configsRead = page.waitForResponse(/\/rest\/v1\/configs\?/);

  // The list of configurations is in, the template is still on its way.
  let refuse = () => {};
  const held = new Promise<void>(resolve => {
    refuse = resolve;
  });

  await page.route(TEMPLATE_READS, async route => {
    await held;
    await route.abort();
  });
  await page.goto(`/boardgames/${data?.id}/edit`);
  await configsRead;
  // Another part of the page may still be loading: only this one stays.
  await expect(page.getByText("Chargement…")).toHaveCount(1);
  await expect(define).toHaveCount(0);

  refuse();
  await expect(
    page.getByText("Impossible de charger le modèle."),
  ).toBeVisible();
  await expect(define).toHaveCount(0);

  await page.unroute(TEMPLATE_READS);
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(
    page.getByRole("button", { name: "Modifier les champs" }),
  ).toBeVisible();
});

test("keeps the configuration on screen when nothing is read on return", async ({
  page,
  context,
}) => {
  const TEMPLATE_READS = "**/rest/v1/config_templates?*";
  const { data } = await adminClient()
    .from("boardgames")
    .select("id")
    .eq("name", CATAN_NAME)
    .single();
  const edit = page.getByRole("button", { name: "Modifier les champs" });

  await page.goto(`/boardgames/${data?.id}/edit`);
  await expect(edit).toBeVisible();

  // What a session that could not be renewed gets: no row, and no error.
  await page.route(TEMPLATE_READS, route => route.fulfill({ json: [] }));
  await context.setOffline(true);
  await expect(banner(page)).toBeVisible();

  const read = page.waitForResponse(TEMPLATE_READS);

  await context.setOffline(false);
  await (await read).finished();
  await expect(banner(page)).toHaveCount(0);
  await expect(edit).toBeVisible();
});
