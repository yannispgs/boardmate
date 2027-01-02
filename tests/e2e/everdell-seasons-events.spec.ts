import { openScoreSheet } from "./utils/end-of-game";
import {
  removeSpecialEvents,
  seasonsInDb,
  seedEverdell,
  upNext,
} from "./utils/everdell";
import { hold } from "./utils/play-screen";
import { adminClient, seedPlayers } from "./utils/supabase";
import { expect, type Locator, type Page, test } from "./utils/test";

/** A player's card on the strip: their season and their own turns. */
function seat(page: Page, name: string): Locator {
  return page.getByRole("button", { name: `Corriger la saison de ${name}` });
}

/**
 * Everdell's seasons (full-suite only — untagged): each player is in their own,
 * opened by a held button that also ends the turn, undone with it, and
 * corrected by hand when it was forgotten. Passing waits for the last one.
 */
test("follows each player's own season, and takes a change back", async ({
  page,
}) => {
  const names = await seedPlayers(2);
  let gameId = "";

  try {
    gameId = await seedEverdell(names);
    await page.goto(`/games/${gameId}/play`);

    const first = seat(page, names[0]);
    const second = seat(page, names[1]);
    const open = page.getByRole("button", { name: "Saison suivante" });
    const pass = page.getByRole("button", { name: "Passe" });

    await expect(first).toContainText("Hiver");
    await expect(first).toContainText("1 tour");
    await expect(second).toContainText("Hiver");
    await expect(second).toContainText("0 tour");
    await expect(pass).toHaveCount(0);

    // Moves the one who was up, and them alone — and the turn goes on.
    await hold(page, open, first.filter({ hasText: "Printemps" }));
    await expect.poll(() => upNext(gameId)).toBe(names[1]);
    await expect(second).toContainText("Hiver");
    expect(await seasonsInDb(gameId)).toEqual([2, 1]);

    // Undoing the turn closes the season it opened.
    await hold(
      page,
      page.getByRole("button", { name: "Tour précédent" }),
      first.filter({ hasText: "Hiver" }),
    );
    await expect.poll(() => upNext(gameId)).toBe(names[0]);
    expect(await seasonsInDb(gameId)).toEqual([1, 1]);

    // Forgotten, it is set by hand and nobody's turn moves. In the last season
    // the same place passes instead.
    await first.click();
    await page
      .getByRole("dialog", { name: `Saison de ${names[0]}` })
      .getByRole("button", { name: "Automne" })
      .click();
    await expect(first).toContainText("Automne");
    await expect(first).toContainText("1 tour");
    await expect(pass).toBeVisible();
    await expect(open).toHaveCount(0);
    expect(await seasonsInDb(gameId)).toEqual([4, 1]);
    expect(await upNext(gameId)).toBe(names[0]);
  } finally {
    if (gameId !== "") {
      await adminClient().from("games").delete().eq("id", gameId);
    }

    await adminClient().from("players").delete().in("name", names);
  }
});

/**
 * Everdell's events (full-suite only — untagged): the special ones are typed in
 * once and drawn while the box is set up, handed out from the left panel with
 * the basic ones, put right when mistyped, and the sheet opens with what they
 * pay.
 */
test("draws special events, gives them out and counts them", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(2);
  const special = `E2E Festival ${names[0]}`;
  const corrected = `E2E Fête ${names[0]}`;
  const extra = `E2E Bal ${names[0]}`;
  let gameId = "";

  try {
    gameId = await seedEverdell(names, { preparing: true });
    await page.goto(`/games/${gameId}/play`);

    // Setting up: the list has nothing, so the event is typed in, which also
    // draws it for this party.
    await page.getByRole("button", { name: /Événements spéciaux/ }).click();

    const picker = page.getByRole("dialog", { name: "Événements spéciaux" });

    await picker.getByRole("button", { name: "Ajouter un événement" }).click();
    await picker.getByLabel("Nom").fill(special);
    await picker.getByLabel("Condition").fill("Avoir le Roi et la Reine");
    await picker.getByRole("button", { name: "Ajouter", exact: true }).click();

    const choice = picker.getByRole("checkbox", { name: special });

    await expect(choice).toBeChecked();
    await picker.getByRole("button", { name: "Fermer" }).click();

    await page.getByRole("button", { name: "Lancer la partie →" }).click();
    await page.getByRole("button", { name: "Ouvrir les événements" }).click();

    const panel = page.getByRole("dialog", { name: "Événements", exact: true });
    const taker = panel.getByLabel(`Preneur — ${special}`);

    await expect(
      panel.getByLabel("Preneur — 4 cartes Production"),
    ).toBeEnabled();

    // One basic event, and the special one — worth more than its card says.
    await panel
      .getByLabel("Preneur — 3 cartes Voyageur")
      .selectOption({ label: names[0] });
    await taker.selectOption({ label: names[0] });
    await panel.getByLabel(`Points — ${special}`, { exact: true }).fill("7");

    await expect
      .poll(async () => {
        const { data } = await admin
          .from("game_milestones")
          .select("points")
          .eq("game_id", gameId)
          .not("points", "is", null);

        return data ?? [];
      })
      .toEqual([{ points: 7 }]);

    // Taken, it can no longer leave the table.
    await panel.getByRole("button", { name: "Changer" }).click();
    await expect(choice).toBeDisabled();

    // Mistyped, it is put right from the same list — but stays on it, now that
    // a party has met it.
    await picker.getByRole("button", { name: `Modifier ${special}` }).click();
    await picker.getByLabel("Nom").fill(corrected);
    await picker.getByRole("button", { name: "Supprimer de la liste" }).click();
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    await expect(picker.getByText(/déjà servi dans une partie/)).toBeVisible();
    await picker.getByRole("button", { name: "Enregistrer" }).click();
    await expect(
      picker.getByRole("checkbox", { name: corrected }),
    ).toBeChecked();

    // One nobody has met goes for good. Typed in while there is room, it is
    // drawn at once, so it is taken off the table first.
    await picker.getByRole("button", { name: "Ajouter un événement" }).click();
    await picker.getByLabel("Nom").fill(extra);
    await picker.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(picker.getByRole("checkbox", { name: extra })).toBeChecked();
    await picker.getByRole("checkbox", { name: extra }).click();
    await picker.getByRole("button", { name: `Modifier ${extra}` }).click();
    await picker.getByRole("button", { name: "Supprimer de la liste" }).click();
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    await expect(picker.getByText(extra)).toHaveCount(0);

    await picker.getByRole("button", { name: "Fermer" }).click();
    // The claim went along with the new name, at the points set by hand.
    await expect(panel.getByLabel(`Preneur — ${corrected}`)).toHaveValue(/./);
    await expect(
      panel.getByLabel(`Points — ${corrected}`, { exact: true }),
    ).toHaveValue("7");
    await panel.getByRole("button", { name: "Fermer" }).click();

    await openScoreSheet(page, "Compter les points");

    const sheet = page.getByRole("dialog", { name: "Comptage des points" });
    const row = "Événements (de base et spéciaux)";
    const line = sheet.getByLabel(`${row} — ${names[0]}`);

    await expect(line).toHaveValue("10");
    await expect(sheet.getByLabel(`${row} — ${names[1]}`)).toHaveValue("");
    await line.fill("12");
    await expect(line).toHaveValue("12");
  } finally {
    await removeSpecialEvents([special, corrected, extra]);

    if (gameId !== "") {
      await admin.from("games").delete().eq("id", gameId);
    }

    await admin.from("players").delete().in("name", names);
  }
});
