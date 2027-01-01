import type { Locator, Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { confirmLaunch, funnelToRecap } from "./funnel";
import {
  adminClient,
  dropSeeded,
  seedBoardgame,
  seedPlayers,
} from "./supabase";

/** A party of three on a game of its own, launched and waiting to be scored. */
export interface SeededParty {
  admin: SupabaseClient;
  players: string[];
  gameId: string;
}

/**
 * Seeds three players and a game scored as `scoring` says, plays the funnel to
 * the launched party, hands it to `scenario`, then drops all of it. `game` says
 * whatever else that game needs to be.
 */
export async function withParty(
  page: Page,
  label: string,
  scoring: Readonly<Record<string, unknown>> | undefined,
  scenario: (party: SeededParty) => Promise<void>,
  game: Readonly<{
    turnMode?: "sequential" | "simultaneous";
    isTimed?: boolean;
  }> = {},
): Promise<void> {
  const admin = adminClient();
  const players = await seedPlayers(3);
  const name = `E2E ${label} ${Date.now().toString(36)}`;
  let boardgameId: string | null = null;
  let gameId: string | null = null;

  try {
    boardgameId = await seedBoardgame(admin, {
      name,
      roundLimit: null,
      scoring,
      ...game,
    });

    // Funnel: our game, no config, all three players.
    await funnelToRecap(page, players, undefined, name);
    await page.getByRole("button", { name: "Créer la partie" }).click();
    gameId = await confirmLaunch(page);

    await scenario({ admin, players, gameId });
  } finally {
    await dropSeeded(admin, {
      games: [gameId],
      boardgames: [boardgameId],
      playerNames: players,
    });
  }
}

/** A sheet the app totals itself, `lines` on it, separated by `tieBreak`. */
export function sheetScoring(
  lines: Array<{ key: string; label: string }>,
  tieBreak: ReadonlyArray<Readonly<Record<string, unknown>>>,
) {
  return {
    timing: "final",
    entry: "categories",
    winCondition: { type: "highest" },
    sheet: lines,
    tieBreak,
  };
}

/** Fills one line of a sheet (or of its correction) for every player, in seat order. */
export async function fillLine(
  scope: Page | Locator,
  line: string,
  players: string[],
  values: number[],
): Promise<void> {
  for (const [i, name] of players.entries()) {
    await scope.getByLabel(`${line} — ${name}`).fill(String(values[i]));
  }
}
