import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BoardgameId, GameId, PlayerId } from "@/lib/domain";
import {
  DuplicateNameError,
  MilestoneInUseError,
  TurnMovedError,
} from "@/lib/repositories/errors";
import { createBoardgameRepository } from "@/lib/supabase/repositories/boardgames";
import { createGameRepository } from "@/lib/supabase/repositories/games";

import { anonClient, userWith } from "./client";
import { losingAnswer, meetingAt, seatTable, TEN_SECONDS } from "./table";

// What Everdell brought: a season per player, opened with a turn and taken back
// with it, and events worth different points, four of which each party draws.
// On a game of its own, so that no event typed here stays in Everdell's list.

const NAME = `Saisons ${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 4)}`;

const { admin, playerIds, db, phone, startGame, firstTurn, books } =
  seatTable();

let boardgameId: BoardgameId;

beforeAll(async () => {
  const { data, error } = await admin
    .from("boardgames")
    .insert({
      name: NAME,
      stages: {
        label: "Tour",
        advance: "pass",
        single: true,
        seasons: ["Hiver", "Printemps", "Été", "Automne"],
      },
      milestones: {
        label: "Événement",
        points: 3,
        max: 3,
        draw: 2,
        scoreKey: "evenements",
        catalogue: [
          { key: "base-production", label: "Production", hint: "", points: 3 },
          ...["a", "b", "c"].map(k => ({
            key: `special-${k}`,
            label: k,
            hint: "",
            points: 4,
            drawn: true,
          })),
        ],
      },
    })
    .select("id")
    .single();

  if (error) {
    throw error;
  }

  boardgameId = data.id as BoardgameId;
});

afterAll(async () => {
  // `seatTable` clears its games after this: the game cannot go before them.
  await admin.from("games").delete().eq("boardgame_id", boardgameId);
  await admin.from("boardgames").delete().eq("id", boardgameId);
});

const PASS_GAME = { advance: "pass", single: true } as const;

/** Every seat's season, in seat order. */
async function seasons(id: GameId): Promise<number[]> {
  const { data } = await admin
    .from("game_players")
    .select("season")
    .eq("game_id", id)
    .order("seat_order");

  return (data ?? []).map(row => row.season);
}

/** Who is up at the table's first turn. */
const first = () => playerIds[0] as PlayerId;

describe("a season opens with the turn that ends", () => {
  it("moves the player up, and nobody else, along with the turn", async () => {
    const id = await startGame(NAME);

    expect(await seasons(id)).toEqual([1, 1, 1]);

    await phone().advanceTurn(id, 10, 0, 0, 0, {
      ...PASS_GAME,
      opensSeason: 2,
      shown: firstTurn(),
    });

    expect(await seasons(id)).toEqual([2, 1, 1]);
    expect(await books(id)).toMatchObject({ turn: 2, playerId: playerIds[1] });
    expect(
      (await phone().getPopulated(id))?.players.map(p => p.season),
    ).toEqual([2, 1, 1]);
  });

  it("opens one season when two phones press together", async () => {
    const id = await startGame(NAME);
    const together = meetingAt("/rpc/advance_turn");
    const press = () =>
      phone(together).advanceTurn(id, 10, 0, 0, 0, {
        ...PASS_GAME,
        opensSeason: 2,
        shown: firstTurn(),
      });
    const both = await Promise.allSettled([press(), press()]);

    expect(both.filter(r => r.status === "rejected")).toHaveLength(1);
    expect(await seasons(id)).toEqual([2, 1, 1]);
  });

  it("opens one season when the answer is lost and the press repeated", async () => {
    const id = await startGame(NAME);
    const flaky = phone(losingAnswer("/rpc/advance_turn"));
    const press = () =>
      flaky.advanceTurn(id, 10, 0, 0, 0, {
        ...PASS_GAME,
        opensSeason: 2,
        shown: firstTurn(),
      });

    await expect(press()).rejects.toThrow();
    await expect(press()).rejects.toBeInstanceOf(TurnMovedError);

    expect(await seasons(id)).toEqual([2, 1, 1]);
    expect((await books(id)).turns).toHaveLength(1);
  });

  it("never opens a second season for a turn that has opened one", async () => {
    const id = await startGame(NAME);

    await admin.from("game_turns").insert({
      game_id: id,
      player_id: first(),
      round: 1,
      turn_no: 1,
      stage: 1,
      duration_s: 30,
      opened_season: 2,
    });
    await admin
      .from("game_players")
      .update({ season: 2 })
      .eq("game_id", id)
      .eq("player_id", first());

    await phone().advanceTurn(id, 10, 0, 0, 0, {
      ...PASS_GAME,
      opensSeason: 3,
    });

    expect(await seasons(id)).toEqual([2, 1, 1]);
  });

  it("writes nothing when the season shown was corrected meanwhile", async () => {
    const id = await startGame(NAME);

    await phone().setPlayerSeason(id, first(), 3);
    const before = await books(id);

    await expect(
      phone().advanceTurn(id, 10, 0, 0, 0, { ...PASS_GAME, opensSeason: 2 }),
    ).rejects.toBeInstanceOf(TurnMovedError);
    expect(await books(id)).toEqual(before);
    expect(await seasons(id)).toEqual([3, 1, 1]);
  });

  it("refuses a season when nobody is up", async () => {
    const id = await startGame(NAME);

    await admin.from("games").update({ current_player_id: null }).eq("id", id);

    const { error } = await db().rpc("advance_turn", {
      p_game: id,
      p_from: { turn: 1, stage: 1, phase: 0, player_id: null },
      p_turn: TEN_SECONDS,
      p_next: { turn: 2, round: 1, stage: 1, phase: 0, player_id: first() },
      p_season: 2,
    });

    expect(error?.code).toBe("BMTRN");
  });

  it("refuses a season no recorded turn would remember", async () => {
    const id = await startGame(NAME);
    const before = await books(id);
    // « Tour précédent » reads the season off the turn's row. Without one, the
    // turn would have moved on and the season stayed shut, in silence.
    const { error } = await db().rpc("advance_turn", {
      p_game: id,
      p_from: { turn: 1, stage: 1, phase: 0, player_id: first() },
      p_turn: null,
      p_next: {
        turn: 2,
        round: 1,
        stage: 1,
        phase: 0,
        player_id: playerIds[1] ?? null,
      },
      p_season: 2,
    });

    expect(error?.code).toBe("22023");
    expect(await books(id)).toEqual(before);
    expect(await seasons(id)).toEqual([1, 1, 1]);
  });

  it("still takes the call of an app that knows nothing of seasons", async () => {
    const id = await startGame(NAME);
    const { error } = await db().rpc("advance_turn", {
      p_game: id,
      p_from: { turn: 1, stage: 1, phase: 0, player_id: first() },
      p_turn: TEN_SECONDS,
      p_next: {
        turn: 2,
        round: 1,
        stage: 1,
        phase: 0,
        player_id: playerIds[1] ?? null,
      },
      p_passing: false,
    });

    expect(error).toBeNull();
    expect((await books(id)).turn).toBe(2);
    expect(await seasons(id)).toEqual([1, 1, 1]);
  });
});

describe("« Tour précédent » takes the season back with the turn", () => {
  /** A party whose first player has just opened the second season. */
  async function openedOnce(): Promise<GameId> {
    const id = await startGame(NAME);

    await phone().advanceTurn(id, 10, 0, 0, 0, {
      ...PASS_GAME,
      opensSeason: 2,
    });

    return id;
  }

  it("hands back both, once", async () => {
    const id = await openedOnce();

    expect(await phone().undoTurn(id, 2)).toBe(10);
    expect(await seasons(id)).toEqual([1, 1, 1]);
    expect(await books(id)).toMatchObject({ turn: 1, playerId: first() });

    expect(await phone().undoTurn(id, 2)).toBeNull();
    expect(await seasons(id)).toEqual([1, 1, 1]);
  });

  it("leaves the season alone when the turn was a plain one", async () => {
    const id = await startGame(NAME);

    await phone().setPlayerSeason(id, first(), 3);
    await phone().advanceTurn(id, 10, 0, 0, 0, PASS_GAME);
    await phone().undoTurn(id, 2);

    expect(await seasons(id)).toEqual([3, 1, 1]);
  });

  it("takes one season off a hand correction that went further", async () => {
    const id = await openedOnce();

    await phone().setPlayerSeason(id, first(), 4);
    await phone().undoTurn(id, 2);

    expect(await seasons(id)).toEqual([3, 1, 1]);
  });

  it("does not take back twice a change already corrected by hand", async () => {
    const id = await openedOnce();

    await phone().setPlayerSeason(id, first(), 1);
    await phone().undoTurn(id, 2);

    expect(await seasons(id)).toEqual([1, 1, 1]);
  });
});

describe("a season set by hand", () => {
  it("touches no turn", async () => {
    const id = await startGame(NAME);
    const before = await books(id);

    await phone().setPlayerSeason(id, playerIds[1] as PlayerId, 3);

    expect(await seasons(id)).toEqual([1, 3, 1]);
    expect(await books(id)).toEqual(before);
  });

  it("is refused below the first season, and to who may not play", async () => {
    const id = await startGame(NAME);
    const reader = await userWith(["games.read"]);

    try {
      await expect(phone().setPlayerSeason(id, first(), 0)).rejects.toThrow(
        /Saison du joueur/,
      );
      await expect(
        createGameRepository(reader.db).setPlayerSeason(id, first(), 2),
      ).rejects.toThrow(/aucune ligne/);
      expect(await seasons(id)).toEqual([1, 1, 1]);
    } finally {
      await reader.dispose();
    }
  });
});

describe("events drawn for the party", () => {
  const draw = async (id: GameId) =>
    (await phone().getPopulated(id))?.milestoneDraw;

  it("puts them on the table one by one, and takes them off", async () => {
    const id = await startGame(NAME);

    expect(await draw(id)).toEqual([]);

    await phone().drawMilestone(id, "special-a", true);
    await phone().drawMilestone(id, "special-a", true);
    await phone().drawMilestone(id, "special-b", true);
    expect(await draw(id)).toEqual(["special-a", "special-b"]);

    await phone().drawMilestone(id, "special-a", false);
    expect(await draw(id)).toEqual(["special-b"]);
  });

  it("adds up what two phones pick at the same moment", async () => {
    const id = await startGame(NAME);
    const together = meetingAt("/rpc/draw_milestone");

    await Promise.all([
      phone(together).drawMilestone(id, "special-a", true),
      phone(together).drawMilestone(id, "special-b", true),
    ]);

    expect([...((await draw(id)) ?? [])].sort()).toEqual([
      "special-a",
      "special-b",
    ]);
  });

  it("refuses one too many, a basic one, and an unknown one", async () => {
    const id = await startGame(NAME);

    await expect(
      phone().drawMilestone(id, "base-production", true),
    ).rejects.toThrow(/Tirage/);
    await expect(phone().drawMilestone(id, "nope", true)).rejects.toThrow(
      /Tirage/,
    );

    await phone().drawMilestone(id, "special-a", true);
    await phone().drawMilestone(id, "special-b", true);
    await expect(phone().drawMilestone(id, "special-c", true)).rejects.toThrow(
      /Tirage/,
    );
    expect(await draw(id)).toEqual(["special-a", "special-b"]);
  });

  it("keeps on the table one that somebody holds", async () => {
    const id = await startGame(NAME);

    await phone().drawMilestone(id, "special-a", true);
    await phone().claimMilestone(id, first(), "special-a");
    await expect(phone().drawMilestone(id, "special-a", false)).rejects.toThrow(
      /Tirage/,
    );

    await phone().releaseMilestone(id, "special-a");
    await phone().drawMilestone(id, "special-a", false);
    expect(await draw(id)).toEqual([]);
  });

  it("is refused to who may not play", async () => {
    const id = await startGame(NAME);
    const reader = await userWith(["games.read", "boardgames.read"]);

    try {
      await expect(
        createGameRepository(reader.db).drawMilestone(id, "special-a", true),
      ).rejects.toThrow(/Tirage/);
      expect(await draw(id)).toEqual([]);
    } finally {
      await reader.dispose();
    }
  });
});

describe("what a claim is worth", () => {
  it("follows the catalogue until the table says otherwise", async () => {
    const id = await startGame(NAME);
    const claims = async () =>
      (await phone().getPopulated(id))?.milestoneClaims;

    await phone().claimMilestone(id, first(), "special-a");
    expect(await claims()).toStrictEqual([
      { playerId: first(), milestoneKey: "special-a", stage: 1 },
    ]);

    await phone().setMilestonePoints(id, "special-a", 9);
    expect((await claims())?.[0]?.points).toBe(9);

    // Handed to somebody else, the figure typed in goes with it.
    await phone().releaseMilestone(id, "special-a");
    await phone().claimMilestone(id, playerIds[1] as PlayerId, "special-a", 9);
    expect(await claims()).toStrictEqual([
      {
        playerId: playerIds[1],
        milestoneKey: "special-a",
        stage: 1,
        points: 9,
      },
    ]);
  });

  it("refuses points nobody holds, and points below zero", async () => {
    const id = await startGame(NAME);

    await expect(
      phone().setMilestonePoints(id, "special-a", 5),
    ).rejects.toThrow(/aucune ligne/);

    await phone().claimMilestone(id, first(), "special-a");
    await expect(
      phone().setMilestonePoints(id, "special-a", -1),
    ).rejects.toThrow(/Points du jalon/);
  });
});

describe("an event added to the game's list", () => {
  const BAL = { key: "special-bal", label: "Bal", hint: "2 fous", points: 6 };

  const catalogue = async () => {
    const { data } = await admin
      .from("boardgames")
      .select("milestones")
      .eq("id", boardgameId)
      .single();

    return (data?.milestones as { catalogue: Array<{ key: string }> } | null)
      ?.catalogue;
  };

  it("is found again by the next parties, once", async () => {
    const boardgames = createBoardgameRepository(db());

    await boardgames.addDrawnMilestone(boardgameId, BAL);
    await expect(
      boardgames.addDrawnMilestone(boardgameId, BAL),
    ).rejects.toBeInstanceOf(DuplicateNameError);

    expect((await catalogue())?.filter(m => m.key === BAL.key)).toEqual([
      { ...BAL, drawn: true },
    ]);

    const id = await startGame(NAME);

    await phone().drawMilestone(id, BAL.key, true);
    expect((await phone().getPopulated(id))?.milestoneDraw).toEqual([BAL.key]);
  });

  it("is refused without the right to change how a game is scored", async () => {
    const before = await catalogue();

    for (const keys of [
      ["boardgames.read", "games.updateLive"],
      ["boardgames.read", "boardgames.update"],
    ]) {
      const other = await userWith(keys);

      try {
        await expect(
          createBoardgameRepository(other.db).addDrawnMilestone(boardgameId, {
            ...BAL,
            key: "special-refused",
            label: "Refusé",
          }),
        ).rejects.toThrow(/Ajout au catalogue/);
      } finally {
        await other.dispose();
      }
    }

    expect(await catalogue()).toEqual(before);
  });

  it("is refused out of bounds, and on a game that draws nothing", async () => {
    const add = (entry: Partial<typeof BAL>, id = boardgameId) =>
      createBoardgameRepository(db()).addDrawnMilestone(id, {
        ...BAL,
        key: "special-refused",
        label: "Refusé",
        ...entry,
      });
    const { data: mars } = await admin
      .from("boardgames")
      .select("id")
      .eq("name", "Terraforming Mars")
      .single();

    await expect(add({ label: "" })).rejects.toThrow(/Ajout/);
    await expect(add({ points: 100 })).rejects.toThrow(/Ajout/);
    await expect(add({}, mars?.id as BoardgameId)).rejects.toThrow(/Ajout/);
  });
});

describe("an event of the list put right, or taken out", () => {
  const list = () => createBoardgameRepository(db());

  /** The catalogue entry, as the database has it. */
  async function entry(key: string) {
    const { data } = await admin
      .from("boardgames")
      .select("milestones")
      .eq("id", boardgameId)
      .single();
    const spec = data?.milestones as {
      catalogue: Array<{ key: string }>;
    } | null;

    return spec?.catalogue.find(m => m.key === key);
  }

  /** A fresh event, filed under the key it is given. */
  async function added(name: string): Promise<string> {
    const key = `special-${name.toLowerCase()}`;

    await list().addDrawnMilestone(boardgameId, {
      key,
      label: name,
      hint: "",
      points: 3,
    });

    return key;
  }

  it("changes what it says and pays, and never its key", async () => {
    const key = await added("Ronde");
    const right = { key, label: "Grande ronde", hint: "3 fous", points: 5 };

    await list().editDrawnMilestone(boardgameId, right);

    expect(await entry(key)).toEqual({ ...right, drawn: true });
  });

  it("keeps both corrections two phones make at the same moment", async () => {
    const one = await added("Duo-un");
    const two = await added("Duo-deux");
    const together = meetingAt("/rpc/edit_drawn_milestone");
    const edit = (key: string) =>
      createBoardgameRepository(db(together)).editDrawnMilestone(boardgameId, {
        key,
        label: `${key} bis`,
        hint: "",
        points: 1,
      });

    await Promise.all([edit(one), edit(two)]);

    expect(await entry(one)).toMatchObject({ label: `${one} bis` });
    expect(await entry(two)).toMatchObject({ label: `${two} bis` });
  });

  it("leaves a claim's own points, and a finished party's score", async () => {
    const key = await added("Payant");
    const [followed, byHand, ended] = [
      await startGame(NAME),
      await startGame(NAME),
      await startGame(NAME),
    ];

    for (const id of [followed, byHand, ended]) {
      await phone().drawMilestone(id, key, true);
      await phone().claimMilestone(id, first(), key);
    }

    await phone().setMilestonePoints(byHand, key, 9);
    await admin
      .from("game_players")
      .update({ score: 3, score_breakdown: { evenements: 3 } })
      .eq("game_id", ended)
      .eq("player_id", first());

    const { error } = await admin
      .from("games")
      .update({ status: "ended", ended_at: new Date().toISOString() })
      .eq("id", ended);

    expect(error).toBeNull();

    await list().editDrawnMilestone(boardgameId, {
      key,
      label: "Payant",
      hint: "",
      points: 8,
    });

    const points = async (id: GameId) =>
      (await phone().getPopulated(id))?.milestoneClaims[0]?.points;

    // Nothing of its own: it reads the catalogue, hence the 8 from now on.
    expect(await points(followed)).toBeUndefined();
    expect(await points(byHand)).toBe(9);
    expect(
      (await phone().getPopulated(ended))?.players.find(
        p => p.playerId === first(),
      ),
    ).toMatchObject({ score: 3, scoreBreakdown: { evenements: 3 } });
  });

  it("refuses the name of another one", async () => {
    const key = await added("Unique");

    await added("Voisin");
    await expect(
      list().editDrawnMilestone(boardgameId, {
        key,
        label: "VOISIN",
        hint: "",
        points: 3,
      }),
    ).rejects.toBeInstanceOf(DuplicateNameError);
    await expect(
      list().addDrawnMilestone(boardgameId, {
        key: "special-unique-2",
        label: "unique",
        hint: "",
        points: 3,
      }),
    ).rejects.toBeInstanceOf(DuplicateNameError);
    expect(await entry(key)).toMatchObject({ label: "Unique" });
  });

  it("takes out one no party has met", async () => {
    const key = await added("Jamais-sorti");

    await list().removeDrawnMilestone(boardgameId, key);

    expect(await entry(key)).toBeUndefined();
  });

  it("keeps one a party has drawn, or given out", async () => {
    const drawn = await added("Sorti");
    const claimed = await added("Remporte");
    const [one, two] = [await startGame(NAME), await startGame(NAME)];

    await phone().drawMilestone(one, drawn, true);
    await phone().claimMilestone(two, first(), claimed);

    for (const key of [drawn, claimed]) {
      await expect(
        list().removeDrawnMilestone(boardgameId, key),
      ).rejects.toBeInstanceOf(MilestoneInUseError);
      expect(await entry(key)).toBeDefined();
    }
  });

  it("never leaves a party with one taken out as it was drawn", async () => {
    for (let i = 0; i < 5; i += 1) {
      const key = await added(`Course-${i}`);
      const id = await startGame(NAME);
      const together = meetingAt("_milestone");

      await Promise.allSettled([
        createBoardgameRepository(db(together)).removeDrawnMilestone(
          boardgameId,
          key,
        ),
        phone(together).drawMilestone(id, key, true),
      ]);

      const onTable = (await phone().getPopulated(id))?.milestoneDraw ?? [];

      expect(onTable.includes(key)).toBe((await entry(key)) !== undefined);
    }
  });

  it("touches neither a basic event nor Terraforming Mars", async () => {
    const { data: mars } = await admin
      .from("boardgames")
      .select("id, milestones")
      .eq("name", "Terraforming Mars")
      .single();
    const basic = await entry("base-production");

    for (const [id, key] of [
      [boardgameId, "base-production"],
      [boardgameId, "special-unknown"],
      [mars?.id as BoardgameId, "maire"],
    ] as const) {
      await expect(
        list().editDrawnMilestone(id, { key, label: "X", hint: "", points: 1 }),
      ).rejects.toThrow(/Correction du catalogue/);
      await expect(list().removeDrawnMilestone(id, key)).rejects.toThrow(
        /Retrait du catalogue/,
      );
    }

    const { data: after } = await admin
      .from("boardgames")
      .select("milestones")
      .eq("name", "Terraforming Mars")
      .single();

    expect(await entry("base-production")).toEqual(basic);
    expect(after?.milestones).toEqual(mars?.milestones);
  });

  it("is refused out of bounds", async () => {
    const key = await added("Borne");
    const edit = (change: object) =>
      list().editDrawnMilestone(boardgameId, {
        key,
        label: "Borne",
        hint: "",
        points: 3,
        ...change,
      });

    await expect(edit({ label: "" })).rejects.toThrow(/Correction/);
    await expect(edit({ points: 100 })).rejects.toThrow(/Correction/);
  });

  it("asks for the right to change how a game is scored", async () => {
    const key = await added("Garde");
    const before = await entry(key);

    for (const keys of [
      ["boardgames.read", "games.read", "games.updateLive"],
      ["boardgames.read", "games.read", "boardgames.update"],
    ]) {
      const other = await userWith(keys);
      const theirs = createBoardgameRepository(other.db);

      try {
        await expect(
          theirs.editDrawnMilestone(boardgameId, {
            key,
            label: "Autre",
            hint: "",
            points: 1,
          }),
        ).rejects.toThrow(/Correction/);
        await expect(
          theirs.removeDrawnMilestone(boardgameId, key),
        ).rejects.toThrow(/Retrait/);
      } finally {
        await other.dispose();
      }
    }

    expect(await entry(key)).toEqual(before);
  });

  it("removes nothing for somebody who cannot see the parties", async () => {
    const key = await added("Cache");
    const id = await startGame(NAME);

    await phone().drawMilestone(id, key, true);
    // To them no party exists: « nobody has drawn it » would be a guess.
    const blind = await userWith([
      "boardgames.read",
      "boardgames.updateScoring",
    ]);

    try {
      await expect(
        createBoardgameRepository(blind.db).removeDrawnMilestone(
          boardgameId,
          key,
        ),
      ).rejects.toThrow(/Retrait/);
      expect(await entry(key)).toBeDefined();
    } finally {
      await blind.dispose();
    }
  });
});

it("gives an anonymous caller none of it", async () => {
  const anon = anonClient();
  const draw = await anon.rpc("draw_milestone", {
    p_game: crypto.randomUUID(),
    p_key: "special-a",
    p_drawn: true,
  });
  const add = await anon.rpc("add_drawn_milestone", {
    p_boardgame: boardgameId,
    p_key: "x",
    p_label: "x",
    p_hint: "",
    p_points: 1,
  });
  const edit = await anon.rpc("edit_drawn_milestone", {
    p_boardgame: boardgameId,
    p_key: "special-a",
    p_label: "x",
    p_hint: "",
    p_points: 1,
  });
  const remove = await anon.rpc("remove_drawn_milestone", {
    p_boardgame: boardgameId,
    p_key: "special-a",
  });

  for (const { error } of [draw, add, edit, remove]) {
    expect(error).not.toBeNull();
  }
});
