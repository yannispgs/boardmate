import { adminClient, boardgameId, EVERDELL_NAME } from "./supabase";

/**
 * An Everdell game at its first turn, seated in the order the players were
 * given. Straight through the admin client: what these tests are about starts
 * on the play screen.
 */
export async function seedEverdell(
  names: string[],
  {
    season = 1,
    preparing = false,
  }: {
    /** The season everybody is in, 1-based. */
    season?: number;
    /** Still setting the box up: not launched yet. */
    preparing?: boolean;
  } = {},
): Promise<string> {
  const admin = adminClient();
  const { data: seeded } = await admin
    .from("players")
    .select("id, name")
    .in("name", names);
  const ids = names.map(
    n => (seeded ?? []).find(p => p.name === n)?.id as string,
  );

  const { data: game } = await admin
    .from("games")
    .insert({
      boardgame_id: await boardgameId(EVERDELL_NAME),
      status: "ongoing",
      round: 1,
      turn: 1,
      stage: 1,
      current_player_id: ids[0],
      ...(preparing ? { play_started_at: null } : {}),
    })
    .select("id")
    .single();
  const gameId = game?.id as string;

  await admin.from("game_players").insert(
    ids.map((player_id, i) => ({
      game_id: gameId,
      player_id,
      seat_order: i,
      season,
    })),
  );

  return gameId;
}

/** The name of the player up, as the database has it. */
export async function upNext(gameId: string): Promise<string | undefined> {
  const { data } = await adminClient()
    .from("games")
    .select("current:players!games_current_player_id_fkey(name)")
    .eq("id", gameId)
    .single();

  return (data?.current as { name?: string } | null)?.name;
}

/** Everybody's season, in seat order, as the database has it. */
export async function seasonsInDb(gameId: string): Promise<number[]> {
  const { data } = await adminClient()
    .from("game_players")
    .select("season")
    .eq("game_id", gameId)
    .order("seat_order");

  return (data ?? []).map(seat => seat.season);
}

/**
 * Takes the special events a test typed in back out of Everdell's list: it is
 * shared by every game, and a second run would be refused the same name.
 */
export async function removeSpecialEvents(labels: string[]): Promise<void> {
  const admin = adminClient();
  const id = await boardgameId(EVERDELL_NAME);
  const { data } = await admin
    .from("boardgames")
    .select("milestones")
    .eq("id", id)
    .single();
  const spec = data?.milestones as { catalogue: { label: string }[] } | null;

  if (spec === null || spec === undefined) {
    return;
  }

  await admin
    .from("boardgames")
    .update({
      milestones: {
        ...spec,
        catalogue: spec.catalogue.filter(m => !labels.includes(m.label)),
      },
    })
    .eq("id", id);
}
