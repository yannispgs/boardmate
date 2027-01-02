import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BoardgameId } from "@/lib/domain";
import { withPhaseClocks } from "@/lib/game/phase";
import { BoardgameInUseError } from "@/lib/repositories/errors";
import { createBoardgameRepository } from "@/lib/supabase/repositories/boardgames";
import {
  authedClient,
  createTestUser,
  deleteTestUser,
  serviceClient,
  type TestUser,
} from "./client";

let user: TestUser;
const createdIds: string[] = [];

// Boardgame names are globally unique; suffix them per run so they never
// collide with seeded data (e.g. Catan) or rows left by a prior failed run.
const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const uniq = (base: string) => `${base} ${RUN}`;

beforeAll(async () => {
  user = await createTestUser();
});

afterAll(async () => {
  const admin = serviceClient();
  if (createdIds.length > 0) {
    await admin.from("boardgames").delete().in("id", createdIds);
  }
  if (user) {
    await deleteTestUser(user.id);
  }
});

function repo() {
  return createBoardgameRepository(authedClient(user.accessToken));
}

describe("boardgames adapter — row ↔ domain mapping & CRUD", () => {
  it("exposes the seeded category-scored games with their scoresheets", async () => {
    const all = await repo().list();
    const byName = (n: string) => all.find(b => b.name === n);

    const foret = byName("Forêt Mixte");
    expect(foret?.scoring?.timing).toBe("final");
    expect(foret?.scoring?.entry).toBe("categories");
    expect(
      foret?.scoring?.sheet?.map(i => ("key" in i ? i.key : null)),
    ).toEqual(["cartesHaut", "cartesBas", "cartesCote", "grotte"]);

    // Nectar left the base sheet — it only comes with Océanie — and the
    // manche goals took its place, as a line the game fills in itself.
    const wingspan = byName("Wingspan");
    expect(wingspan?.scoring?.entry).toBe("categories");
    expect(
      wingspan?.scoring?.sheet?.map(i => ("key" in i ? i.key : null)),
    ).toEqual([
      "oiseaux",
      "objectifsManche",
      "oeufs",
      "cartesObjectif",
      "nourritureStockee",
      "cartesRecouvertes",
    ]);
    expect(wingspan?.minPlayers).toBe(1);
    expect(wingspan?.maxPlayers).toBe(5);

    const everdell = byName("Everdell");
    expect(everdell?.scoring?.timing).toBe("final");
    expect(everdell?.scoring?.entry).toBe("categories");
    expect(
      everdell?.scoring?.sheet?.map(i => ("key" in i ? i.key : null)),
    ).toEqual(["cartes", "jetonsPoint", "prosperite", "voyage", "evenements"]);
    // The rulebook's order: the most events, then the most resources left —
    // both asked of the table, the higher count winning.
    expect(
      everdell?.scoring?.tieBreak?.map(t => [t.key, t.source, t.direction]),
    ).toEqual([
      ["eventsAchieved", "ask", "highest"],
      ["resourcesLeft", "ask", "highest"],
    ]);
    expect(everdell?.turnCountVaries).toBe(true);
    expect(everdell?.minPlayers).toBe(1);
    expect(everdell?.maxPlayers).toBe(4);

    const darwin = byName("Sur les traces de Darwin");

    expect(darwin?.scoring?.entry).toBe("categories");
    expect(
      darwin?.scoring?.sheet?.map(i => ("key" in i ? i.key : null)),
    ).toEqual([
      "decouvertes",
      "cartographie",
      "publications",
      "theories",
      "pionDarwin",
    ]);
    // The most points in Théories, read off the sheet the table filled in —
    // nothing asked; then a shared win.
    expect(darwin?.scoring?.tieBreak).toEqual([
      {
        key: "theories",
        label: "Le plus de PV en Théories",
        source: "category",
        category: "theories",
        direction: "highest",
      },
    ]);
    expect(darwin?.roundLimit).toBe(12);
    expect(darwin?.turnMode).toBe("sequential");
    expect(darwin?.minPlayers).toBe(2);
    expect(darwin?.maxPlayers).toBe(5);

    // Won or lost together, with no points and no fixed number of turns.
    const pandemic = byName("Pandemic");

    expect(pandemic?.kind).toBe("cooperative");
    expect(pandemic?.scoring).toBeNull();
    expect(pandemic?.roundLimit).toBeNull();
    expect(pandemic?.timed).toBe(true);
    expect(pandemic?.minPlayers).toBe(2);
    expect(pandemic?.maxPlayers).toBe(4);
  });

  it("maps a created row to the domain shape with defaults", async () => {
    const bg = await repo().create({
      name: uniq("Catan"),
      minPlayers: 3,
      maxPlayers: 4,
    });
    createdIds.push(bg.id);

    expect(bg.name).toBe(uniq("Catan"));
    expect(bg.minPlayers).toBe(3);
    expect(bg.maxPlayers).toBe(4);
    expect(bg.kind).toBe("competitive"); // DB default
    expect(bg.turnMode).toBe("sequential"); // DB default
    expect(bg.timed).toBe(true); // DB default — almost every game is timed
    // DB default — a party is worth walking back through the funnel for unless
    // the game says otherwise.
    expect(bg.chainable).toBe(false);
    expect(bg.tags).toEqual([]); // DB default
    expect(bg.isActive).toBe(true); // DB default
    expect(bg.trackSeatStats).toBe(false); // DB default
    expect(bg.boardGenerator).toBeNull(); // played on no generated board
    expect(bg.hasGames).toBe(false); // no games yet
    expect(bg.logoUrl).toBeNull();
    expect(typeof bg.createdAt).toBe("string");
    expect(bg).not.toHaveProperty("min_players");
    expect(bg).not.toHaveProperty("created_at");
  });

  it("persists the full field set and reads it back", async () => {
    const created = await repo().create({
      name: uniq("Scythe"),
      minPlayers: 1,
      maxPlayers: 5,
      recMinPlayers: 3,
      recMaxPlayers: 4,
      avgDurationMin: 115,
      tags: ["stratégie", "4x"],
      turnMode: "simultaneous",
      timed: false,
      chainable: true,
      trackSeatStats: true,
      boardGenerator: "catan",
    });
    createdIds.push(created.id);

    const fetched = await repo().get(created.id);
    expect(fetched).toEqual(created);
    expect(fetched?.recMinPlayers).toBe(3);
    expect(fetched?.avgDurationMin).toBe(115);
    expect(fetched?.tags).toEqual(["stratégie", "4x"]);
    expect(fetched?.turnMode).toBe("simultaneous");
    // A game the editor said not to time keeps its clock off — the column used
    // to be writable by migrations only, so nothing carried this through.
    expect(fetched?.timed).toBe(false);
    // And a game the editor said deals one party after another keeps offering
    // the next one, without a migration to grant it.
    expect(fetched?.chainable).toBe(true);
    expect(fetched?.trackSeatStats).toBe(true);
    expect(fetched?.boardGenerator).toBe("catan");

    const all = await repo().list();
    expect(all.some(b => b.id === created.id)).toBe(true);
    const names = all.map(b => b.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("updates a subset of fields", async () => {
    const created = await repo().create({ name: uniq("Wingspan") });
    createdIds.push(created.id);
    expect(created.roundLimit).toBeNull(); // open-ended by default
    expect(created.roundLimitByPlayers).toEqual({});

    const updated = await repo().update(created.id, {
      avgDurationMin: 60,
      tags: ["oiseaux"],
      logoUrl: "https://example.com/logo.png",
      kind: "cooperative",
      roundLimit: 20,
      roundLimitByPlayers: { 2: 24, 5: 16 },
      dice: { count: 2, sides: 6 },
      scoring: {
        timing: "final",
        entry: "total",
        winCondition: { type: "highest" },
        allowNegative: false,
      },
    });
    expect(updated.name).toBe(uniq("Wingspan")); // untouched
    expect(updated.roundLimit).toBe(20); // fixed-length game
    expect(updated.roundLimitByPlayers).toEqual({ 2: 24, 5: 16 });
    expect(updated.avgDurationMin).toBe(60);
    expect(updated.tags).toEqual(["oiseaux"]);
    expect(updated.logoUrl).toBe("https://example.com/logo.png");
    expect(updated.kind).toBe("cooperative");
    expect(updated.dice).toEqual({ count: 2, sides: 6 });
    expect(updated.scoring).toEqual({
      timing: "final",
      entry: "total",
      winCondition: { type: "highest" },
      allowNegative: false,
    });

    // Clearing the scoring and dice back to unset round-trips as null.
    const cleared = await repo().update(created.id, {
      scoring: null,
      dice: null,
    });
    expect(cleared.scoring).toBeNull();
    expect(cleared.dice).toBeNull();
    expect(cleared.timed).toBe(true); // said nothing about it, so unchanged
  });

  it("turns the clock off on a game already recorded as timed", async () => {
    const created = await repo().create({ name: uniq("Papayoo-like") });
    createdIds.push(created.id);

    expect(created.timed).toBe(true);

    // The whole point of the field being editable: a game entered before
    // anybody noticed its turns are a card being laid down can be corrected
    // without a migration.
    const untimed = await repo().update(created.id, { timed: false });

    expect(untimed.timed).toBe(false);
    expect((await repo().get(created.id))?.timed).toBe(false);
  });

  it("changes a phase's clock and keeps the rulebook's draft block", async () => {
    const created = await repo().create({ name: uniq("Phased") });
    createdIds.push(created.id);

    // Laid down the way a migration does it — the app never writes phases
    // from scratch, only their clocks.
    await serviceClient()
      .from("boardgames")
      .update({
        phases: [
          {
            key: "research",
            label: "Découverte",
            mode: "simultaneous",
            clock: "stopwatch",
            draft: { configKey: "draft", oddStage: "right" },
          },
          {
            key: "action",
            label: "Projets",
            mode: "sequential",
            clock: "turnTimer",
          },
        ],
      })
      .eq("id", created.id);

    const phased = await repo().get(created.id);
    const updated = await repo().update(created.id, {
      phases: withPhaseClocks(phased?.phases ?? [], {
        research: "none",
        action: "stopwatch",
      }),
    });

    expect(updated.phases?.map(p => p.clock)).toEqual(["none", "stopwatch"]);
    expect(updated.phases?.[0].draft).toEqual({
      configKey: "draft",
      oddStage: "right",
    });
  });

  it("round-trips the tie-break rules the editor writes", async () => {
    const created = await repo().create({ name: uniq("Duck-like") });
    createdIds.push(created.id);

    const saved = await repo().update(created.id, {
      scoring: {
        timing: "final",
        entry: "total",
        winCondition: { type: "lowest" },
        allowNegative: false,
        tieBreak: [
          {
            key: "revealed",
            label: "Le moins de cartes révélées",
            direction: "lowest",
            source: "ask",
            help: "Cartes révélées devant chaque joueur",
          },
          {
            key: "turn",
            label: "Celui dont c'est le tour",
            direction: "highest",
            source: "currentTurn",
          },
        ],
      },
    });

    expect(saved.scoring?.tieBreak).toHaveLength(2);
    expect(saved.scoring?.tieBreak?.[0].direction).toBe("lowest");
    expect(saved.scoring?.tieBreak?.[1].source).toBe("currentTurn");

    // Deleting the last rule has to leave nothing behind: an empty list would
    // read as « the rulebook has rules », which decides ties differently.
    const none = await repo().update(created.id, {
      scoring: {
        timing: "final",
        entry: "total",
        winCondition: { type: "lowest" },
        allowNegative: false,
      },
    });

    expect(none.scoring).not.toHaveProperty("tieBreak");
  });

  it("round-trips a category scoresheet (sections, fields, colours, bonus)", async () => {
    const created = await repo().create({ name: uniq("Cascadia-like") });
    createdIds.push(created.id);

    const scoring = {
      timing: "final" as const,
      entry: "categories" as const,
      winCondition: { type: "highest" as const },
      allowNegative: false,
      sheet: [
        {
          label: "Biomes",
          rankBonus: [3, 1],
          categories: [
            { key: "foret", label: "Forêt", colors: ["#21632D"] },
            {
              key: "montagne",
              label: "Montagne",
              colors: ["#5E636D", "#CCE2F3"],
            },
          ],
        },
        { key: "bonus", label: "Bonus" },
      ],
    };

    const updated = await repo().update(created.id, { scoring });
    expect(updated.scoring).toEqual(scoring);

    // And it survives a fresh read from the database.
    const fetched = await repo().get(created.id);
    expect(fetched?.scoring).toEqual(scoring);
  });

  it("round-trips the team formats, and plays no team format by default", async () => {
    const created = await repo().create({ name: uniq("Symbiose-like") });
    createdIds.push(created.id);

    expect(created.teamFormats).toBeNull();

    const teamFormats = [
      { players: 4, teams: 2, alternateSeats: true },
      {
        players: 5,
        maxPlayers: 12,
        teams: 2,
        alternateSeats: false,
        uneven: true,
        teamsOnly: true,
      },
    ];
    const updated = await repo().update(created.id, { teamFormats });
    expect(updated.teamFormats).toEqual(teamFormats);
    expect((await repo().get(created.id))?.teamFormats).toEqual(teamFormats);

    const born = await repo().create({
      name: uniq("Symbiose-born"),
      teamFormats: [{ players: 4, teams: 2, alternateSeats: true }],
    });
    createdIds.push(born.id);
    expect(born.teamFormats).toEqual([
      { players: 4, teams: 2, alternateSeats: true },
    ]);
  });

  it("removes a boardgame that has no games", async () => {
    const created = await repo().create({ name: uniq("Throwaway") });
    const removed = await repo().get(created.id);
    expect(removed).not.toBeNull();

    await repo().remove(created.id);
    expect(await repo().get(created.id)).toBeNull();
  });

  it("deactivates a boardgame (is_active -> false) without deleting it", async () => {
    const created = await repo().create({ name: "Deactivate BG" });
    createdIds.push(created.id);

    const deactivated = await repo().setActive(created.id, false);
    expect(deactivated.isActive).toBe(false);

    const still = await repo().get(created.id);
    expect(still?.isActive).toBe(false);
  });

  it("flags hasGames and blocks deletion once a game exists", async () => {
    const admin = serviceClient();
    const created = await repo().create({ name: "Played BG" });
    createdIds.push(created.id);

    // Fresh boardgame: no games yet.
    expect((await repo().get(created.id))?.hasGames).toBe(false);

    const gid = (
      await admin
        .from("games")
        .insert({ boardgame_id: created.id })
        .select("id")
        .single()
    ).data?.id as string;

    try {
      // The trigger flips has_games; the FK restricts deletion.
      expect((await repo().get(created.id))?.hasGames).toBe(true);
      const listed = (await repo().list()).find(b => b.id === created.id);
      expect(listed?.hasGames).toBe(true);
      await expect(repo().remove(created.id)).rejects.toBeInstanceOf(
        BoardgameInUseError,
      );
    } finally {
      await admin.from("games").delete().eq("id", gid);
    }
  });

  it("returns null from get for an unknown id", async () => {
    const missing = await repo().get(
      "00000000-0000-0000-0000-000000000000" as BoardgameId,
    );
    expect(missing).toBeNull();
  });

  it("uploads a logo and returns a public URL that serves the bytes", async () => {
    const file = new File(["PNGDATA"], "logo.png", { type: "image/png" });
    const url = await repo().uploadLogo(file);
    expect(url).toMatch(/\/storage\/v1\/object\/public\/logos\//);

    // Public bucket: the URL is reachable without auth.
    const res = await fetch(url);
    expect(res.ok).toBe(true);
    expect(await res.text()).toBe("PNGDATA");

    // Cleanup the uploaded object.
    const path = url.split("/logos/")[1];
    await serviceClient().storage.from("logos").remove([path]);
  });
});

describe("boardgames adapter — error mapping", () => {
  const BAD_UUID = "not-a-uuid" as BoardgameId;

  it("rethrows a generic error when create hits a check violation", async () => {
    // Whitespace-only name violates the length check (23514) → generic rethrow.
    await expect(repo().create({ name: "   " })).rejects.toThrow();
  });

  it("rethrows a generic error on an invalid id (get/update/setActive/remove)", async () => {
    await expect(repo().get(BAD_UUID)).rejects.toThrow();

    await expect(repo().update(BAD_UUID, { name: "X" })).rejects.toThrow();

    await expect(repo().setActive(BAD_UUID, false)).rejects.toThrow();

    await expect(repo().remove(BAD_UUID)).rejects.toThrow();
  });
});
