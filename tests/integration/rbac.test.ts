import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BoardgameId, GameId, PlayerId } from "@/lib/domain";
import type { Database } from "@/lib/supabase/database.types";
import { createGameRepository } from "@/lib/supabase/repositories/games";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
  roleWith,
  serviceClient,
  type TestUser,
  userWith,
} from "./client";

// The other half of OWASP A01. `rls.test.ts` proves an anonymous visitor is
// refused; this file proves a *signed-in* one is too, until somebody hands him
// a role. That is the whole point of the RBAC socle: authentication stopped
// being authorisation.

let nobody: TestUser;
let admin: TestUser;
let adminRoleId: string;

beforeAll(async () => {
  [nobody, admin] = await Promise.all([
    createTestUser({ admin: false }),
    createTestUser(),
  ]);

  const { data } = await serviceClient()
    .from("roles")
    .select("id")
    .eq("key", "admin")
    .single();
  adminRoleId = data?.id as string;
});

afterAll(async () => {
  await Promise.all(
    [nobody, admin].filter(Boolean).map(user => deleteTestUser(user.id)),
  );
});

/**
 * A throwaway boardgame carrying two games: one still being played, one already
 * filed. Returns a `dispose` for the same reason `userWith` does.
 *
 * Everything the status split has to say needs the pair — the game itself, the
 * rows hanging off it, the phase times — so each test would otherwise open on
 * the same twenty lines of seeding.
 */
async function gamesOnBothSidesOfTheSplit(label: string) {
  const service = serviceClient();
  const { data: boardgame } = await service
    .from("boardgames")
    .insert({ name: `${label}-${Date.now()}` })
    .select("*")
    .single();
  const boardgameId = boardgame?.id as string;

  const { data: created } = await service
    .from("games")
    .insert([
      { boardgame_id: boardgameId, status: "ongoing" },
      {
        boardgame_id: boardgameId,
        status: "ended",
        ended_at: new Date().toISOString(),
      },
    ])
    .select("*");

  return {
    live: created?.find(game => game.status === "ongoing")?.id as string,
    done: created?.find(game => game.status === "ended")?.id as string,
    async dispose() {
      await service.from("games").delete().eq("boardgame_id", boardgameId);
      await service.from("boardgames").delete().eq("id", boardgameId);
    },
  };
}

describe("RBAC — a signed-in account with no role holds nothing", () => {
  it("reads no boardgame, though the catalogue is seeded", async () => {
    const db = authedClient(nobody.accessToken);

    const seeded = await serviceClient().from("boardgames").select("id");
    expect(seeded.data?.length).toBeGreaterThan(0);

    const read = await db.from("boardgames").select("*");
    expect(read.error).toBeNull(); // RLS filters, it does not shout
    expect(read.data).toEqual([]);
  });

  it("is refused when creating a player", async () => {
    const { error } = await authedClient(nobody.accessToken)
      .from("players")
      .insert({ name: `Nobody-${Date.now().toString(36)}` })
      .select("*");

    expect(error?.code).toBe("42501");
  });

  it("changes nothing when updating a boardgame", async () => {
    const admin = serviceClient();
    const { data: seeded } = await admin
      .from("boardgames")
      .insert({ name: `RBAC-${Date.now()}` })
      .select("*")
      .single();
    const id = seeded?.id as string;

    try {
      // A refused UPDATE is silent: zero rows touched, no error at all.
      const update = await authedClient(nobody.accessToken)
        .from("boardgames")
        .update({ name: "Renamed by nobody" })
        .eq("id", id)
        .select("*");
      expect(update.error).toBeNull();
      expect(update.data).toEqual([]);

      const still = await admin
        .from("boardgames")
        .select("name")
        .eq("id", id)
        .single();
      expect(still.data?.name).toBe(seeded?.name);
    } finally {
      await admin.from("boardgames").delete().eq("id", id);
    }
  });

  it("sees the permission catalogue but no role", async () => {
    const db = authedClient(nobody.accessToken);

    const permissions = await db.from("permissions").select("key");
    expect(permissions.data?.length).toBeGreaterThan(0);

    const roles = await db.from("roles").select("key");
    expect(roles.data).toEqual([]);
  });

  it("reports an empty permission list", async () => {
    const { data, error } = await authedClient(nobody.accessToken).rpc(
      "my_permissions",
    );

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

describe("RBAC — an administrator holds everything", () => {
  it("reports every permission of the catalogue", async () => {
    const catalogue = await serviceClient().from("permissions").select("key");
    const { data } = await authedClient(admin.accessToken).rpc(
      "my_permissions",
    );

    expect(data?.length).toBe(catalogue.data?.length);
  });

  it("holds a permission no role_permissions row grants", async () => {
    // `is_admin` *is* the grant — the seeded role deliberately carries no link
    // rows, so a permission added by a later migration is covered for free.
    const links = await serviceClient()
      .from("role_permissions")
      .select("permission_key")
      .eq("role_id", adminRoleId);
    expect(links.data).toEqual([]);

    const { data } = await authedClient(admin.accessToken).rpc(
      "has_permission",
      { p_key: "boardgames.delete" },
    );
    expect(data).toBe(true);
  });
});

describe("RBAC — the administrator door only closes from the database", () => {
  it("refuses to delete an administrator assignment", async () => {
    const victim = await createTestUser();

    try {
      const del = await authedClient(admin.accessToken)
        .from("user_roles")
        .delete()
        .eq("user_id", victim.id)
        .select("*");
      expect(del.error).toBeNull(); // silent, as every RLS refusal is
      expect(del.data).toEqual([]);

      const still = await serviceClient()
        .from("user_roles")
        .select("user_id")
        .eq("user_id", victim.id);
      expect(still.data?.length).toBe(1);
    } finally {
      await deleteTestUser(victim.id);
    }
  });

  it("refuses to turn the administrator flag off", async () => {
    const { error } = await authedClient(admin.accessToken)
      .from("roles")
      .update({ is_admin: false })
      .eq("id", adminRoleId)
      .select("*");

    expect(error?.code).toBe("42501");
  });

  it("refuses to create a role that is administrator", async () => {
    const { error } = await authedClient(admin.accessToken)
      .from("roles")
      .insert({ key: `evil-${Date.now()}`, label: "Evil", is_admin: true })
      .select("*");

    expect(error?.code).toBe("42501");
  });

  it("refuses to delete the seeded role", async () => {
    const del = await authedClient(admin.accessToken)
      .from("roles")
      .delete()
      .eq("id", adminRoleId)
      .select("*");

    expect(del.error?.code).toBe("23514"); // check_violation, raised by trigger
  });
});

// The five keys the catalogue deliberately splits finer than CRUD. Each pair is
// only worth its extra line if holding one really does refuse the other.
describe("RBAC — keys finer than CRUD", () => {
  it("separates renaming a player from taking him out of the selection", async () => {
    const service = serviceClient();
    const { data: player } = await service
      .from("players")
      .insert({ name: `Split-${Date.now().toString(36)}` })
      .select("*")
      .single();
    const id = player?.id as string;

    const editor = await userWith(["players.read", "players.update"]);
    const remover = await userWith(["players.read", "players.disable"]);

    try {
      const renamed = await editor.db
        .from("players")
        .update({ name: `Renamed-${Date.now().toString(36)}` })
        .eq("id", id)
        .select("*");
      expect(renamed.data?.length).toBe(1);

      const hidden = await editor.db
        .from("players")
        .update({ is_active: false })
        .eq("id", id)
        .select("*");
      expect(hidden.error?.code).toBe("42501");

      const disabled = await remover.db
        .from("players")
        .update({ is_active: false })
        .eq("id", id)
        .select("*");
      expect(disabled.data?.length).toBe(1);

      const misnamed = await remover.db
        .from("players")
        .update({ name: `Nope-${Date.now().toString(36)}` })
        .eq("id", id)
        .select("*");
      expect(misnamed.error?.code).toBe("42501");
    } finally {
      await Promise.all([editor.dispose(), remover.dispose()]);
      await service.from("players").delete().eq("id", id);
    }
  });

  // Owner's rule (2026-08-14): every resource that can be deactivated carries
  // the pair, and the two halves are handed out separately — the hand trusted to
  // tidy up is not automatically the hand that decides who comes back.
  it.each(["players", "boardgames"] as const)(
    "separates taking a %s row out of the selection from putting it back",
    async family => {
      const service = serviceClient();
      const { data: row } = await service
        .from(family)
        .insert({ name: `Toggle-${Date.now().toString(36)}` })
        .select("*")
        .single();
      const id = row?.id as string;

      const disabler = await userWith([`${family}.read`, `${family}.disable`]);
      const enabler = await userWith([`${family}.read`, `${family}.enable`]);

      try {
        const overreach = await enabler.db
          .from(family)
          .update({ is_active: false })
          .eq("id", id)
          .select("*");
        expect(overreach.error?.code).toBe("42501");

        const removed = await disabler.db
          .from(family)
          .update({ is_active: false })
          .eq("id", id)
          .select("*");
        expect(removed.data?.length).toBe(1);

        const undone = await disabler.db
          .from(family)
          .update({ is_active: true })
          .eq("id", id)
          .select("*");
        expect(undone.error?.code).toBe("42501");

        const restored = await enabler.db
          .from(family)
          .update({ is_active: true })
          .eq("id", id)
          .select("*");
        expect(restored.data?.length).toBe(1);
      } finally {
        await Promise.all([disabler.dispose(), enabler.dispose()]);
        await service.from(family).delete().eq("id", id);
      }
    },
  );

  it("lets `games.create` write the whole party it just opened", async () => {
    // Owner's rule (2026-08-14): needing `games.updateLive` to finish creating
    // reads like a bug. The setup rows therefore answer to `games.create` too —
    // and the gameplay rows deliberately do not.
    const service = serviceClient();
    const { data: boardgame } = await service
      .from("boardgames")
      .insert({ name: `Funnel-${Date.now()}` })
      .select("*")
      .single();
    const boardgameId = boardgame?.id as string;
    const { data: subject } = await service
      .from("players")
      .insert({ name: `Funnel-${Date.now().toString(36)}` })
      .select("*")
      .single();
    const playerId = subject?.id as string;

    const opener = await userWith(["games.read", "games.create"]);

    try {
      // The very first game of this boardgame: creating it flips `has_games`,
      // which must not be mistaken for editing the fiche.
      const { data: game, error } = await opener.db
        .from("games")
        .insert({ boardgame_id: boardgameId })
        .select("*")
        .single();
      expect(error).toBeNull();

      const gameId = game?.id as string;

      const seated = await opener.db
        .from("game_players")
        .insert({ game_id: gameId, player_id: playerId, seat_order: 0 })
        .select("*");
      expect(seated.error).toBeNull();

      // …but the evening is not his to play.
      const played = await opener.db
        .from("game_turns")
        .insert({
          game_id: gameId,
          round: 1,
          turn_no: 1,
          duration_s: 30,
        })
        .select("*");
      expect(played.error?.code).toBe("42501");
    } finally {
      await opener.dispose();
      await service.from("games").delete().eq("boardgame_id", boardgameId);
      await service.from("players").delete().eq("id", playerId);
      await service.from("boardgames").delete().eq("id", boardgameId);
    }
  });

  it("separates the game being played from the game already filed", async () => {
    const { live, done, dispose } = await gamesOnBothSidesOfTheSplit("Split");
    const player = await userWith(["games.read", "games.updateLive"]);
    const archivist = await userWith(["games.read", "games.updateDone"]);

    try {
      const played = await player.db
        .from("games")
        .update({ round: 2 })
        .eq("id", live)
        .select("*");
      expect(played.data?.length).toBe(1);

      const rewritten = await player.db
        .from("games")
        .update({ round: 9 })
        .eq("id", done)
        .select("*");
      expect(rewritten.data).toEqual([]);

      const corrected = await archivist.db
        .from("games")
        .update({ round: 3 })
        .eq("id", done)
        .select("*");
      expect(corrected.data?.length).toBe(1);

      const meddled = await archivist.db
        .from("games")
        .update({ round: 9 })
        .eq("id", live)
        .select("*");
      expect(meddled.data).toEqual([]);
    } finally {
      await Promise.all([player.dispose(), archivist.dispose(), dispose()]);
    }
  });

  it("corrects a filed party's time only with games.updateDone", async () => {
    const { done, dispose } = await gamesOnBothSidesOfTheSplit("Retime");
    const player = await userWith(["games.read", "games.updateLive"]);
    const archivist = await userWith(["games.read", "games.updateDone"]);
    // Moves the filed party to `startedAt`, as `who` — nothing else written.
    const redate = (who: typeof player, startedAt: string) =>
      who.db.rpc("correct_party_time", {
        p_game: done,
        p_turns: [],
        p_phases: [],
        p_dates: { startedAt, playStartedAt: null, endedAt: startedAt },
      });

    try {
      const refused = await redate(player, "2026-01-01T10:00:00.000Z");
      expect(refused.error?.code).toBe("42501");

      const corrected = await redate(archivist, "2026-01-02T10:00:00.000Z");
      expect(corrected.error).toBeNull();

      const { data } = await serviceClient()
        .from("games")
        .select("started_at")
        .eq("id", done)
        .single();
      expect(new Date(data?.started_at ?? "").toISOString()).toBe(
        "2026-01-02T10:00:00.000Z",
      );
    } finally {
      await Promise.all([player.dispose(), archivist.dispose(), dispose()]);
    }
  });

  it("lets a player end his game with its last turn, scores and winner", async () => {
    const { live, dispose } = await gamesOnBothSidesOfTheSplit("Closing");
    const service = serviceClient();
    const { data: subject } = await service
      .from("players")
      .insert({ name: `Closing-${Date.now().toString(36)}` })
      .select("*")
      .single();
    const playerId = subject?.id as PlayerId;
    await service
      .from("game_players")
      .insert({ game_id: live, player_id: playerId, seat_order: 0 });
    await service
      .from("games")
      .update({ current_player_id: playerId })
      .eq("id", live);

    const player = await userWith(["games.read", "games.updateLive"]);

    try {
      await createGameRepository(player.db).end(
        live as GameId,
        [playerId],
        [{ playerId, score: 17, breakdown: { cards: 17 } }],
        null,
        {
          elapsedSeconds: 42,
          pauseCount: 0,
          pauseDurationSeconds: 0,
          overtimeSeconds: 0,
          turnMode: "sequential",
          blockedById: null,
          waitedSeconds: 0,
          staged: false,
        },
      );

      const { data: turns } = await service
        .from("game_turns")
        .select("player_id, duration_s")
        .eq("game_id", live);

      expect(turns).toEqual([{ player_id: playerId, duration_s: 42 }]);

      // Written before the close, while the game was still the player's to
      // write: after it, they reached no row and the party ended blank.
      const { data: seat } = await service
        .from("game_players")
        .select("score, score_breakdown, is_winner")
        .eq("game_id", live)
        .single();

      expect(seat).toEqual({
        score: 17,
        score_breakdown: { cards: 17 },
        is_winner: true,
      });

      // And once over, the game is out of the player's reach.
      const meddled = await player.db
        .from("game_players")
        .update({ score: 99 })
        .eq("game_id", live)
        .select("*");

      expect(meddled.data).toEqual([]);
    } finally {
      await player.dispose();
      await dispose();
      await service.from("players").delete().eq("id", playerId);
    }
  });

  it("lets a player stop his game, then score it, though it is no longer played", async () => {
    const { live, dispose } = await gamesOnBothSidesOfTheSplit("Stopped");
    const service = serviceClient();
    const { data: subject } = await service
      .from("players")
      .insert({ name: `Stopped-${Date.now().toString(36)}` })
      .select("*")
      .single();
    const playerId = subject?.id as PlayerId;
    await service
      .from("game_players")
      .insert({ game_id: live, player_id: playerId, seat_order: 0 });
    await service
      .from("games")
      .update({ current_player_id: playerId })
      .eq("id", live);

    const player = await userWith(["games.read", "games.updateLive"]);
    const games = createGameRepository(player.db);

    try {
      await games.stop(live as GameId, {
        elapsedSeconds: 42,
        pauseCount: 0,
        pauseDurationSeconds: 0,
        overtimeSeconds: 0,
        turnMode: "sequential",
        blockedById: null,
        waitedSeconds: 0,
        staged: false,
      });

      // `scoring` is not `ongoing`, and `games.updateDone` is not his: the
      // party must still read as live, or the table that stopped it could
      // never hand its points in.
      await games.claimScoring(live as GameId);
      await games.end(live as GameId, [playerId], [{ playerId, score: 17 }]);

      const { data: game } = await service
        .from("games")
        .select("status")
        .eq("id", live)
        .single();
      const { data: turns } = await service
        .from("game_turns")
        .select("duration_s")
        .eq("game_id", live);

      expect(game?.status).toBe("ended");
      expect(turns).toEqual([{ duration_s: 42 }]);
    } finally {
      await player.dispose();
      await dispose();
      await service.from("players").delete().eq("id", playerId);
    }
  });

  it("carries the parent's status down to the rows hanging off it", async () => {
    const { live, done, dispose } = await gamesOnBothSidesOfTheSplit("Child");
    const player = await userWith(["games.read", "games.updateLive"]);

    try {
      const turn = { round: 1, turn_no: 1, duration_s: 30 };

      const onLive = await player.db
        .from("game_turns")
        .insert({ game_id: live, ...turn })
        .select("*");
      expect(onLive.error).toBeNull();

      const onDone = await player.db
        .from("game_turns")
        .insert({ game_id: done, ...turn })
        .select("*");
      expect(onDone.error?.code).toBe("42501");
    } finally {
      await Promise.all([player.dispose(), dispose()]);
    }
  });

  // `game_phases` was born five days after the permission model and copied the
  // pre-RBAC template, so it stayed open to any signed-in account while its nine
  // sibling tables were gated. It is asserted on its own rather than folded into
  // the test above: the gap was invisible precisely because nothing named it.
  it("gates the phase times like every other row hanging off a game", async () => {
    const { live, done, dispose } = await gamesOnBothSidesOfTheSplit("Phase");
    const player = await userWith(["games.read", "games.updateLive"]);

    try {
      const phase = { stage: 1, phase_key: "action", duration_s: 42 };

      const byNobody = await authedClient(nobody.accessToken)
        .from("game_phases")
        .insert({ game_id: live, ...phase })
        .select("*");
      expect(byNobody.error?.code).toBe("42501");

      const onLive = await player.db
        .from("game_phases")
        .insert({ game_id: live, ...phase })
        .select("*");
      expect(onLive.error).toBeNull();

      const onDone = await player.db
        .from("game_phases")
        .insert({ game_id: done, ...phase })
        .select("*");
      expect(onDone.error?.code).toBe("42501");

      // Reading is filtered, not refused — the row exists, he just isn't shown it.
      const read = await authedClient(nobody.accessToken)
        .from("game_phases")
        .select("*")
        .eq("game_id", live);
      expect(read.error).toBeNull();
      expect(read.data).toEqual([]);
    } finally {
      await Promise.all([player.dispose(), dispose()]);
    }
  });

  it("separates a game's fiche from its barème, column by column", async () => {
    const service = serviceClient();
    const { data: boardgame } = await service
      .from("boardgames")
      .insert({ name: `Fiche-${Date.now()}` })
      .select("*")
      .single();
    const id = boardgame?.id as string;

    const editor = await userWith(["boardgames.read", "boardgames.update"]);
    const scorer = await userWith([
      "boardgames.read",
      "boardgames.updateScoring",
    ]);

    try {
      const renamed = await editor.db
        .from("boardgames")
        .update({ name: `Fiche-renamed-${Date.now()}` })
        .eq("id", id)
        .select("*");
      expect(renamed.data?.length).toBe(1);

      // Same row, same UPDATE — only the column tells them apart, which is why
      // this one is refused by a trigger and not by the policy.
      const rescored = await editor.db
        .from("boardgames")
        .update({ scoring: { mode: "final" } })
        .eq("id", id)
        .select("*");
      expect(rescored.error?.code).toBe("42501");

      const scored = await scorer.db
        .from("boardgames")
        .update({ scoring: { mode: "final" } })
        .eq("id", id)
        .select("*");
      expect(scored.data?.length).toBe(1);

      const misnamed = await scorer.db
        .from("boardgames")
        .update({ name: `Nope-${Date.now()}` })
        .eq("id", id)
        .select("*");
      expect(misnamed.error?.code).toBe("42501");

      // The phases' clocks are rules of play, not the fiche: the editor's
      // « Phases de la manche » drawer writes on the barème's side.
      const phases = [
        { key: "p1", label: "Phase", mode: "sequential", clock: "none" },
      ];
      const reclockedByEditor = await editor.db
        .from("boardgames")
        .update({ phases })
        .eq("id", id)
        .select("*");
      const reclockedByScorer = await scorer.db
        .from("boardgames")
        .update({ phases })
        .eq("id", id)
        .select("*");

      expect(reclockedByEditor.error?.code).toBe("42501");
      expect(reclockedByScorer.data?.length).toBe(1);
    } finally {
      await Promise.all([editor.dispose(), scorer.dispose()]);
      await service.from("boardgames").delete().eq("id", id);
    }
  });

  it("separates composing a role from handing it out", async () => {
    const service = serviceClient();
    // Both hold `faq.read` too: nobody gives what he does not hold.
    const composer = await userWith(["roles.read", "roles.update", "faq.read"]);
    const granter = await userWith(["roles.read", "roles.assign", "faq.read"]);
    const subject = await createTestUser({ admin: false });
    const { data: role } = await service
      .from("roles")
      .insert({ key: `handout-${Date.now()}`, label: "À distribuer" })
      .select("*")
      .single();
    const roleId = role?.id as string;

    try {
      const composed = await composer.db
        .from("role_permissions")
        .insert({ role_id: roleId, permission_key: "faq.read" })
        .select("*");
      expect(composed.error).toBeNull();

      const handedOut = await composer.db
        .from("user_roles")
        .insert({ user_id: subject.id, role_id: roleId })
        .select("*");
      expect(handedOut.error?.code).toBe("42501");

      const granted = await granter.db
        .from("user_roles")
        .insert({ user_id: subject.id, role_id: roleId })
        .select("*");
      expect(granted.error).toBeNull();

      // …and the admin door stays shut in this direction too, or `roles.assign`
      // would be a one-step promotion to administrator.
      const promoted = await granter.db
        .from("user_roles")
        .insert({ user_id: subject.id, role_id: adminRoleId })
        .select("*");
      expect(promoted.error?.code).toBe("42501");
    } finally {
      await Promise.all([composer.dispose(), granter.dispose()]);
      await deleteTestUser(subject.id);
      await service.from("roles").delete().eq("id", roleId);
    }
  });
});

// Straight at PostgREST, which is where the boundary is: the screens only spare
// the reader a refusal.
describe("RBAC — nobody gives a right he does not hold", () => {
  type Db = SupabaseClient<Database>;

  function addPermission(db: Db, roleId: string, key: string) {
    return db
      .from("role_permissions")
      .insert({ role_id: roleId, permission_key: key })
      .select("*");
  }

  function giveRole(db: Db, userId: string, roleId: string) {
    return db
      .from("user_roles")
      .insert({ user_id: userId, role_id: roleId })
      .select("*");
  }

  async function permissionsOf(roleId: string) {
    const { data } = await serviceClient()
      .from("role_permissions")
      .select("permission_key")
      .eq("role_id", roleId);

    return data?.map(link => link.permission_key).sort();
  }

  async function rolesOf(userId: string) {
    const { data } = await serviceClient()
      .from("user_roles")
      .select("role_id")
      .eq("user_id", userId);

    return data?.map(link => link.role_id).sort();
  }

  it("adds to a role only a permission the account holds", async () => {
    const composer = await userWith(["roles.read", "roles.update", "faq.read"]);
    const target = await roleWith([]);

    try {
      const lacked = await addPermission(
        composer.db,
        target.id,
        "games.delete",
      );
      expect(lacked.error?.code).toBe("42501");

      // His own role is no exception: that would be a promotion.
      const onHimself = await addPermission(
        composer.db,
        composer.role.id,
        "games.delete",
      );
      expect(onHimself.error?.code).toBe("42501");

      const held = await addPermission(composer.db, target.id, "faq.read");
      expect(held.error).toBeNull();

      expect(await permissionsOf(target.id)).toEqual(["faq.read"]);
    } finally {
      await composer.dispose();
      await target.dispose();
    }
  });

  it("refuses a role holding one permission too many, to oneself included", async () => {
    const granter = await userWith(["roles.read", "roles.assign", "faq.read"]);
    const subject = await createTestUser({ admin: false });
    const richer = await roleWith(["faq.read", "games.delete"]);
    const within = await roleWith(["faq.read"]);

    try {
      for (const userId of [subject.id, granter.user.id]) {
        const refused = await giveRole(granter.db, userId, richer.id);
        expect(refused.error?.code).toBe("42501");

        const given = await giveRole(granter.db, userId, within.id);
        expect(given.error).toBeNull();
      }

      expect(await rolesOf(subject.id)).toEqual([within.id]);
      expect(await rolesOf(granter.user.id)).toEqual(
        [granter.role.id, within.id].sort(),
      );
    } finally {
      await granter.dispose();
      await deleteTestUser(subject.id);
      await Promise.all([richer.dispose(), within.dispose()]);
    }
  });

  it("measures the role as it is, not as the account is allowed to see it", async () => {
    // Without `roles.read` the grid is empty to him: checked under his own
    // rights, every role would look like one that holds nothing.
    const granter = await userWith(["roles.assign"]);
    const richer = await roleWith(["games.delete"]);

    try {
      const seen = await granter.db.from("role_permissions").select("*");
      expect(seen.data).toEqual([]);

      const { error } = await granter.db
        .from("user_roles")
        .insert({ user_id: granter.user.id, role_id: richer.id });
      expect(error?.code).toBe("42501");
      expect(await rolesOf(granter.user.id)).toEqual([granter.role.id]);
    } finally {
      await granter.dispose();
      await richer.dispose();
    }
  });

  it("lets an administrator give anything that may be given", async () => {
    const service = serviceClient();
    const { data: catalogue } = await service
      .from("permissions")
      .select("key")
      .eq("billable", false);
    const keys = catalogue?.map(permission => permission.key) ?? [];
    const subject = await createTestUser({ admin: false });
    const target = await roleWith([]);
    const db = authedClient(admin.accessToken);

    try {
      const composed = await db
        .from("role_permissions")
        .insert(keys.map(key => ({ role_id: target.id, permission_key: key })));
      expect(composed.error).toBeNull();
      expect(await permissionsOf(target.id)).toEqual(keys.sort());

      const given = await giveRole(db, subject.id, target.id);
      expect(given.error).toBeNull();
    } finally {
      await deleteTestUser(subject.id);
      await target.dispose();
    }
  });

  it("gives nothing by rewriting a row that is already there", async () => {
    const insider = await userWith([
      "roles.read",
      "roles.update",
      "roles.assign",
    ]);
    const richer = await roleWith(["games.delete"]);

    try {
      const reticked = await insider.db
        .from("role_permissions")
        .update({ permission_key: "games.delete" })
        .eq("role_id", insider.role.id)
        .eq("permission_key", "roles.read");
      expect(reticked.error?.code).toBe("42501");

      const swapped = await insider.db
        .from("user_roles")
        .update({ role_id: richer.id })
        .eq("user_id", insider.user.id);
      expect(swapped.error?.code).toBe("42501");

      expect(await permissionsOf(insider.role.id)).toEqual([
        "roles.assign",
        "roles.read",
        "roles.update",
      ]);
      expect(await rolesOf(insider.user.id)).toEqual([insider.role.id]);
    } finally {
      await insider.dispose();
      await richer.dispose();
    }
  });

  it("keeps a role's identity out of reach, or he would step into another", async () => {
    // Assignments and permissions follow `roles.id`: whoever may rewrite it
    // slides a richer role under the one he wears. Aimed at a role of the
    // test's own — the administrator row is everybody's.
    const editor = await userWith([
      "roles.read",
      "roles.create",
      "roles.update",
    ]);
    const richer = await roleWith(["games.delete"]);

    try {
      const moved = await editor.db
        .from("roles")
        .update({ id: crypto.randomUUID() })
        .eq("id", richer.id)
        .select("*");
      expect(moved.error?.code).toBe("42501");

      const merged = await editor.db
        .from("roles")
        .upsert(
          { id: crypto.randomUUID(), key: richer.key, label: richer.label },
          { onConflict: "key" },
        );
      expect(merged.error?.code).toBe("42501");

      const renamed = await editor.db
        .from("roles")
        .update({ label: `${richer.label} bis` })
        .eq("id", richer.id)
        .select("*");
      expect(renamed.data?.length).toBe(1);
    } finally {
      await editor.dispose();
      await richer.dispose();
    }
  });

  describe("create_role", () => {
    /** The arguments of a creation nobody else in the run is making. */
    function newRole(keys: string[]) {
      const key = `cree-${crypto.randomUUID()}`;

      return {
        p_key: key,
        p_label: key,
        p_description: "Ce qu'il fait.",
        p_permission_keys: keys,
      };
    }

    function roleNamed(key: string) {
      return serviceClient()
        .from("roles")
        .select("id, role_permissions(permission_key)")
        .eq("key", key);
    }

    async function dropRole(key: string) {
      await serviceClient().from("roles").delete().eq("key", key);
    }

    it("writes the role and what it holds, a key listed twice included", async () => {
      const creator = await userWith([
        "roles.read",
        "roles.create",
        "roles.update",
        "faq.read",
      ]);
      const role = newRole(["faq.read", "roles.read", "faq.read"]);

      try {
        const { data, error } = await creator.db.rpc("create_role", role);
        expect(error).toBeNull();
        expect(data).toMatchObject({
          key: role.p_key,
          label: role.p_label,
          description: "Ce qu'il fait.",
          is_admin: false,
          is_system: false,
        });
        expect(await permissionsOf(data?.id as string)).toEqual([
          "faq.read",
          "roles.read",
        ]);
      } finally {
        await creator.dispose();
        await dropRole(role.p_key);
      }
    });

    it("leaves no role behind when one of its permissions is refused", async () => {
      const creator = await userWith([
        "roles.read",
        "roles.create",
        "roles.update",
        "faq.read",
      ]);
      const richer = newRole(["faq.read", "games.delete"]);
      const unknown = newRole(["inconnue"]);

      try {
        const refused = await creator.db.rpc("create_role", richer);
        expect(refused.error?.code).toBe("42501");
        expect((await roleNamed(richer.p_key)).data).toEqual([]);

        const invented = await authedClient(admin.accessToken).rpc(
          "create_role",
          unknown,
        );
        expect(invented.error).not.toBeNull();
        expect((await roleNamed(unknown.p_key)).data).toEqual([]);
      } finally {
        await creator.dispose();
        await dropRole(richer.p_key);
        await dropRole(unknown.p_key);
      }
    });

    it("asks for the right to create, then for the right to compose", async () => {
      const composer = await userWith(["roles.read", "roles.update"]);
      const creator = await userWith(["roles.read", "roles.create"]);
      const empty = newRole([]);
      const filled = newRole(["roles.read"]);

      try {
        const uncreated = await composer.db.rpc("create_role", empty);
        expect(uncreated.error?.code).toBe("42501");

        const uncomposed = await creator.db.rpc("create_role", filled);
        expect(uncomposed.error?.code).toBe("42501");
        expect((await roleNamed(filled.p_key)).data).toEqual([]);

        const bare = await creator.db.rpc("create_role", empty);
        expect(bare.error).toBeNull();
        expect((await roleNamed(empty.p_key)).data).toHaveLength(1);
      } finally {
        await Promise.all([composer.dispose(), creator.dispose()]);
        await dropRole(empty.p_key);
        await dropRole(filled.p_key);
      }
    });

    it("is out of reach of an anonymous visitor", async () => {
      const { error } = await anonClient().rpc("create_role", newRole([]));

      expect(error?.code).toBe("42501");
    });
  });

  describe("set_role_permissions", () => {
    async function labelOf(roleId: string) {
      const { data } = await serviceClient()
        .from("roles")
        .select("label")
        .eq("id", roleId)
        .single();

      return data?.label;
    }

    it("lets an account give up its right to edit roles, two arguments included", async () => {
      const keys = ["faq.read", "roles.read", "roles.update"];
      const before = await userWith(keys);
      const now = await userWith(keys);

      try {
        // As the app before this one calls it, then as this one does.
        const old = await before.db.rpc("set_role_permissions", {
          p_role_id: before.role.id,
          p_permission_keys: ["faq.read"],
        });
        expect(old.error).toBeNull();
        expect(await permissionsOf(before.role.id)).toEqual(["faq.read"]);

        const current = await now.db.rpc("set_role_permissions", {
          p_role_id: now.role.id,
          p_permission_keys: ["faq.read"],
          p_expected_keys: keys,
        });
        expect(current.error).toBeNull();
        expect(await permissionsOf(now.role.id)).toEqual(["faq.read"]);
      } finally {
        await Promise.all([before.dispose(), now.dispose()]);
      }
    });

    it("renames and adds with the rights held before the save took them away", async () => {
      const keys = ["roles.read", "roles.update"];
      const editor = await userWith(keys);
      const reader = await roleWith(["faq.read"]);

      try {
        await serviceClient()
          .from("user_roles")
          .insert({ user_id: editor.user.id, role_id: reader.id });

        const { error } = await editor.db.rpc("set_role_permissions", {
          p_role_id: editor.role.id,
          p_permission_keys: ["faq.read"],
          p_expected_keys: keys,
          p_label: `${editor.role.label} bis`,
        });
        expect(error).toBeNull();
        expect(await permissionsOf(editor.role.id)).toEqual(["faq.read"]);
        expect(await labelOf(editor.role.id)).toBe(`${editor.role.label} bis`);
      } finally {
        await editor.dispose();
        await reader.dispose();
      }
    });

    it("writes nothing when the role is no longer the one that was read", async () => {
      const target = await roleWith(["faq.read"]);
      const db = authedClient(admin.accessToken);

      try {
        // One permission gone since, one come since, and both at once.
        for (const seen of [["faq.read", "games.read"], [], ["games.read"]]) {
          const { error } = await db.rpc("set_role_permissions", {
            p_role_id: target.id,
            p_permission_keys: ["faq.update", "games.read"],
            p_expected_keys: seen,
            p_label: "Trop tard",
          });

          expect(error?.code).toBe("BMROL");
        }

        expect(await permissionsOf(target.id)).toEqual(["faq.read"]);
        expect(await labelOf(target.id)).toBe(target.label);
      } finally {
        await target.dispose();
      }
    });

    it("takes a permission listed twice once, and refuses a null one", async () => {
      const target = await roleWith(["faq.read", "games.delete"]);
      const db = authedClient(admin.accessToken);

      try {
        for (const keys of [["faq.read", null], null]) {
          const { error } = await db.rpc("set_role_permissions", {
            p_role_id: target.id,
            p_permission_keys: keys as string[],
            p_label: "Refusé",
          });

          expect(error?.code).toBe("22004");
        }

        expect(await permissionsOf(target.id)).toEqual([
          "faq.read",
          "games.delete",
        ]);
        expect(await labelOf(target.id)).toBe(target.label);

        const twice = await db.rpc("set_role_permissions", {
          p_role_id: target.id,
          p_permission_keys: ["games.read", "games.read"],
        });
        expect(twice.error).toBeNull();
        expect(await permissionsOf(target.id)).toEqual(["games.read"]);
      } finally {
        await target.dispose();
      }
    });

    it("compares what the role holds, not the order it was read in", async () => {
      const target = await roleWith(["faq.read", "games.read"]);
      const db = authedClient(admin.accessToken);

      try {
        for (const seen of [
          ["games.read", "faq.read"],
          ["faq.read", "games.read"],
        ]) {
          const { error } = await db.rpc("set_role_permissions", {
            p_role_id: target.id,
            p_permission_keys: ["faq.read", "games.read"],
            p_expected_keys: seen,
          });

          expect(error).toBeNull();
        }
      } finally {
        await target.dispose();
      }
    });

    it("still refuses a permission the account lacks, name included", async () => {
      const editor = await userWith(["roles.read", "roles.update", "faq.read"]);
      const target = await roleWith(["faq.read"]);

      try {
        const asked = {
          p_role_id: target.id,
          p_permission_keys: ["faq.read", "games.delete"],
        };
        const old = await editor.db.rpc("set_role_permissions", asked);
        expect(old.error?.code).toBe("42501");

        const current = await editor.db.rpc("set_role_permissions", {
          ...asked,
          p_expected_keys: ["faq.read"],
          p_label: "Refusé",
        });
        expect(current.error?.code).toBe("42501");

        expect(await permissionsOf(target.id)).toEqual(["faq.read"]);
        expect(await labelOf(target.id)).toBe(target.label);
      } finally {
        await editor.dispose();
        await target.dispose();
      }
    });

    it("is out of reach of a visitor, and of an account that may not edit roles", async () => {
      const reader = await userWith(["roles.read", "faq.read"]);
      const target = await roleWith([]);
      const asked = { p_role_id: target.id, p_permission_keys: ["faq.read"] };

      try {
        const visitor = await anonClient().rpc("set_role_permissions", asked);
        expect(visitor.error?.code).toBe("42501");

        const refused = await reader.db.rpc("set_role_permissions", {
          ...asked,
          p_expected_keys: [],
        });
        expect(refused.error?.code).toBe("42501");
        expect(await permissionsOf(target.id)).toEqual([]);
      } finally {
        await reader.dispose();
        await target.dispose();
      }
    });
  });

  it("answers no for a role that does not exist, and nothing to a visitor", async () => {
    const unknown = { p_role_id: crypto.randomUUID() };

    const asked = await authedClient(admin.accessToken).rpc(
      "can_give_role",
      unknown,
    );
    expect(asked.data).toBe(false);

    const anonymous = await anonClient().rpc("can_give_role", unknown);
    expect(anonymous.error?.code).toBe("42501");
  });
});

// `accounts()` is the one function in the schema that reaches into `auth`, so
// it is the one worth pressing on: it runs past RLS by construction, and the
// table next to the one it reads holds password hashes and recovery tokens.
describe("RBAC — naming the accounts a role can be handed to", () => {
  it("answers an account with no role with an empty list, not an error", async () => {
    const { data, error } = await authedClient(nobody.accessToken).rpc(
      "accounts",
    );

    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("is out of reach of an anonymous visitor", async () => {
    const { error } = await anonClient().rpc("accounts");

    expect(error).not.toBeNull();
  });

  it("hands `roles.read` the identities, and strictly nothing else", async () => {
    const reader = await userWith(["roles.read"]);

    try {
      const { data, error } = await reader.db.rpc("accounts");

      expect(error).toBeNull();
      expect(data?.length).toBeGreaterThan(0);

      const listed = data?.find(row => row.user_id === admin.id);

      expect(listed?.email).toBe(admin.email);
      // Four columns, named one by one: `select *` on `auth.users` would have
      // handed over `encrypted_password` and every recovery token beside it.
      expect(Object.keys(listed ?? {}).sort()).toEqual([
        "created_at",
        "email",
        "last_sign_in_at",
        "user_id",
      ]);
    } finally {
      await reader.dispose();
    }
  });

  it("leaves out an account that has been deleted", async () => {
    const gone = await createTestUser({ admin: false });

    try {
      // Soft delete: the row survives in `auth.users` with `deleted_at` set,
      // and it is nobody to hand a role to.
      await serviceClient().auth.admin.deleteUser(gone.id, true);

      const { data } = await authedClient(admin.accessToken).rpc("accounts");

      expect(data?.some(row => row.user_id === gone.id)).toBe(false);
    } finally {
      await deleteTestUser(gone.id);
    }
  });
});

describe("RBAC — a composed role grants exactly what it lists", () => {
  it("opens reading and nothing else", async () => {
    const service = serviceClient();
    const reader = await createTestUser({ admin: false });
    const { data: role } = await service
      .from("roles")
      .insert({ key: `reader-${Date.now()}`, label: "Lecteur" })
      .select("*")
      .single();
    const roleId = role?.id as string;

    try {
      await service
        .from("role_permissions")
        .insert({ role_id: roleId, permission_key: "boardgames.read" });
      await service
        .from("user_roles")
        .insert({ user_id: reader.id, role_id: roleId });

      const db = authedClient(reader.accessToken);

      const read = await db.from("boardgames").select("id");
      expect(read.data?.length).toBeGreaterThan(0);

      const created = await db
        .from("boardgames")
        .insert({ name: `Nope-${Date.now()}` })
        .select("*");
      expect(created.error?.code).toBe("42501");

      const { data: mine } = await db.rpc("my_permissions");
      expect(mine).toEqual(["boardgames.read"]);
    } finally {
      await deleteTestUser(reader.id);
      await service.from("roles").delete().eq("id", roleId);
    }
  });

  it("refuses a billable permission on a role that is not administrator", async () => {
    const service = serviceClient();
    const { data: role } = await service
      .from("roles")
      .insert({ key: `billing-${Date.now()}`, label: "Payant" })
      .select("*")
      .single();
    const roleId = role?.id as string;
    const key = "boardgames.delete";

    try {
      await service
        .from("permissions")
        .update({ billable: true })
        .eq("key", key);

      const { error } = await service
        .from("role_permissions")
        .insert({ role_id: roleId, permission_key: key })
        .select("*");
      expect(error?.code).toBe("23514");
    } finally {
      await service
        .from("permissions")
        .update({ billable: false })
        .eq("key", key);
      await service.from("roles").delete().eq("id", roleId);
    }
  });
});

describe("a finished game entered after the fact", () => {
  it("leaves nothing behind when refused, even without the right to delete", async () => {
    const service = serviceClient();
    const label = `Ajout-${Date.now()}`;
    const { data: boardgame } = await service
      .from("boardgames")
      .insert({ name: label })
      .select("id")
      .single();
    const { data: player } = await service
      .from("players")
      .insert({ name: label })
      .select("id")
      .single();
    const boardgameId = boardgame?.id as BoardgameId;
    const playerId = player?.id as PlayerId;
    const scribe = await userWith(["games.read", "games.create"]);
    const enter = (players: PlayerId[]) =>
      createGameRepository(scribe.db).createFinished({
        boardgameId,
        endedAt: "2026-03-01T20:00:00.000Z",
        winnerIds: [playerId],
        players: players.map((id, seatOrder) => ({
          playerId: id,
          seatOrder,
          score: 10,
          breakdown: null,
        })),
      });
    const recorded = async () =>
      (await service.from("games").select("id").eq("boardgame_id", boardgameId))
        .data ?? [];

    try {
      await expect(
        enter([playerId, crypto.randomUUID() as PlayerId]),
      ).rejects.toThrow(/partie terminée/);

      expect(await recorded()).toEqual([]);

      const game = await enter([playerId]);

      expect(await recorded()).toEqual([{ id: game.id }]);
    } finally {
      await service.from("games").delete().eq("boardgame_id", boardgameId);
      await service.from("boardgames").delete().eq("id", boardgameId);
      await service.from("players").delete().eq("id", playerId);
      await scribe.dispose();
    }
  });
});

describe("logos bucket", () => {
  const png = new Blob(["fake-logo"], { type: "image/png" });

  function logos(db: SupabaseClient<Database>) {
    return db.storage.from("logos");
  }

  it("refuses a file from a signed-in account that edits no boardgame", async () => {
    const path = `test/${crypto.randomUUID()}.png`;
    const { error } = await logos(authedClient(nobody.accessToken)).upload(
      path,
      png,
    );
    await logos(serviceClient()).remove([path]);

    expect(error).not.toBeNull();
  });

  it.each(["boardgames.create", "boardgames.update"])(
    "takes a logo from an account holding %s",
    async key => {
      const editor = await userWith([key]);
      const path = `test/${crypto.randomUUID()}.png`;

      try {
        const { error } = await logos(editor.db).upload(path, png);

        expect(error).toBeNull();
      } finally {
        await logos(serviceClient()).remove([path]);
        await editor.dispose();
      }
    },
  );

  it("takes nothing but a PNG or a JPEG of a reasonable size", async () => {
    const path = `test/${crypto.randomUUID()}`;
    const bucket = logos(authedClient(admin.accessToken));
    const page = await bucket.upload(
      `${path}.html`,
      new Blob(["<script></script>"], { type: "text/html" }),
    );
    const huge = await bucket.upload(
      `${path}.png`,
      new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "image/png" }),
    );
    await logos(serviceClient()).remove([`${path}.html`, `${path}.png`]);

    expect(page.error).not.toBeNull();
    expect(huge.error).not.toBeNull();
  });

  it("leaves everybody's logos alone when a bare account overwrites or deletes them", async () => {
    const path = `test/${crypto.randomUUID()}.png`;
    const service = logos(serviceClient());
    await service.upload(path, png);

    try {
      const bucket = logos(authedClient(nobody.accessToken));
      await bucket.update(path, new Blob(["taken"], { type: "image/png" }));
      await bucket.remove([path]);
      const { data } = await service.download(path);

      expect(await data?.text()).toBe("fake-logo");
    } finally {
      await service.remove([path]);
    }
  });
});
