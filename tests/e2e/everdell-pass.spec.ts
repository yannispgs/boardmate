import { seedEverdell, upNext } from "./utils/everdell";
import { hold } from "./utils/play-screen";
import { adminClient, seedPlayers } from "./utils/supabase";
import { expect, test } from "./utils/test";

/**
 * Everdell's « Passe » (full-suite only — untagged): a player who passes is out
 * for good, the others carry on counting their own turns, and the last one to
 * pass ends the game — straight to its points, with no second generation.
 */
test("takes passed players out, and the last pass stops the game", async ({
  page,
}) => {
  const admin = adminClient();
  const names = await seedPlayers(2);
  let gameId = "";

  try {
    // The last season already: passing is a thing of that one only.
    gameId = await seedEverdell(names, { season: 4 });
    await page.goto(`/games/${gameId}/play`);

    const pass = page.getByRole("button", { name: "Passe" });
    const next = page.getByRole("button", { name: "Tour suivant →" });
    // The header line, not the ribbon's mark of the same words.
    const progress = page
      .getByRole("paragraph")
      .filter({ hasText: /^Tour \d+$/ });

    // A lap counts each player's own turns: the second player is on their first.
    await expect(progress).toHaveText("Tour 1");
    await next.click();
    await expect.poll(() => upNext(gameId)).toBe(names[1]);
    await expect(progress).toHaveText("Tour 1");

    // The second player passes: the first is up again, on their second turn.
    await hold(page, pass, progress.filter({ hasText: "Tour 2" }));
    await expect.poll(() => upNext(gameId)).toBe(names[0]);

    // Nobody left to hand over to: the turn comes straight back.
    await next.click();
    await expect(progress).toHaveText("Tour 3");
    await expect.poll(() => upNext(gameId)).toBe(names[0]);

    // The last one in passes: the game stops, waiting for its points.
    await hold(page, pass, page.getByText("Scores à saisir", { exact: true }));
    await expect(next).toHaveCount(0);

    const { data: stopped } = await admin
      .from("games")
      .select("status, stage")
      .eq("id", gameId)
      .single();

    expect(stopped?.status).toBe("scoring");
    expect(stopped?.stage).toBe(1);
  } finally {
    if (gameId !== "") {
      await admin.from("games").delete().eq("id", gameId);
    }

    await admin.from("players").delete().in("name", names);
  }
});
