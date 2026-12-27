import { describe, expect, it } from "vitest";

import type { GameId } from "@/lib/domain";
import { AlreadyEndedError, TurnMovedError } from "@/lib/repositories/errors";
import type { GameRepository, ShownTurn } from "@/lib/repositories/types";
import { createGameRepository } from "@/lib/supabase/repositories/games";

import { anonClient, userWith } from "./client";
import {
  goesTo,
  losingAnswer,
  meetingAt,
  seatTable,
  TEN_SECONDS,
} from "./table";

// « Phase terminée », the next manche, the dice and « Terminer la partie » are
// each recorded once, or not at all.

type PhaseClose = Parameters<GameRepository["endPhase"]>[1];

const { admin, playerIds, db, phone, startGame, firstTurn, books } =
  seatTable();

/** Closes Terraforming Mars' first phase, from a phone that shows it. */
const discovery = (shown: ShownTurn = firstTurn()): PhaseClose => ({
  phaseKey: "discovery",
  durationS: 20,
  heldS: 0,
  next: { index: 1, stageEnds: false },
  shown,
});

/** Banks a manche of Phase 10, which leaves the game where it stands. */
const manche = (heldS?: number): PhaseClose => ({
  phaseKey: "manche",
  durationS: 300,
  heldS,
  next: { index: 0, stageEnds: false },
  shown: firstTurn(),
});

/** What the two answers of `both` came to: one press in, one refused. */
async function onlyOneCounts(both: [Promise<void>, Promise<void>]) {
  const refused = (await Promise.allSettled(both)).filter(
    r => r.status === "rejected",
  );

  expect(refused).toHaveLength(1);
  expect(refused[0]?.reason).toBeInstanceOf(TurnMovedError);
}

describe("close_phase — a phase is banked once", () => {
  it("counts once a press sent again after its answer was lost", async () => {
    const id = await startGame("Terraforming Mars");
    const flaky = phone(losingAnswer("/rpc/close_phase"));

    await expect(flaky.endPhase(id, discovery())).rejects.toThrow(
      /Passage à la phase suivante/,
    );
    await expect(flaky.endPhase(id, discovery())).rejects.toBeInstanceOf(
      TurnMovedError,
    );

    expect(await books(id)).toMatchObject({
      turn: 1,
      stage: 1,
      phase: 1,
      phases: [{ phase_key: "discovery", duration_s: 20 }],
    });
  });

  it("closes the phase once when two phones press together", async () => {
    const id = await startGame("Terraforming Mars");
    const together = meetingAt("/rpc/close_phase");

    await onlyOneCounts([
      phone(together).endPhase(id, discovery()),
      phone(together).endPhase(id, discovery()),
    ]);
    expect(await books(id)).toMatchObject({
      phase: 1,
      phases: [{ phase_key: "discovery", duration_s: 20 }],
    });
  });

  it("counts once a manche whose bank leaves the game where it stands", async () => {
    const id = await startGame("Phase 10");
    const flaky = phone(losingAnswer("/rpc/close_phase"));

    await expect(flaky.endPhase(id, manche(0))).rejects.toThrow();
    await expect(flaky.endPhase(id, manche(0))).rejects.toBeInstanceOf(
      TurnMovedError,
    );
    expect((await books(id)).phases).toEqual([
      { phase_key: "manche", duration_s: 300 },
    ]);

    // Known to hold them, the phase takes more; so does a phone that does not say.
    await phone().endPhase(id, manche(300));
    await phone().endPhase(id, manche());
    expect((await books(id)).phases).toEqual([
      { phase_key: "manche", duration_s: 900 },
    ]);
  });

  it("banks a manche closed by hand though the seats changed meanwhile", async () => {
    const id = await startGame("Phase 10");
    const { turn, stage, phase } = firstTurn();

    await admin
      .from("games")
      .update({ current_player_id: playerIds[1] })
      .eq("id", id);
    await phone().endPhase(id, {
      ...manche(0),
      shown: { turn, stage, phase },
    });

    expect((await books(id)).phases).toEqual([
      { phase_key: "manche", duration_s: 300 },
    ]);
  });

  it("writes no second of a phase whose step is refused", async () => {
    const id = await startGame("Terraforming Mars");
    const before = await books(id);
    const { error } = await db().rpc("close_phase", {
      p_game: id,
      p_from: {},
      p_phase_key: "discovery",
      p_duration: 20,
      // No stage 0: the second write fails, and takes the first back.
      p_next: { round: 1, stage: 0, phase: 1, player_id: null },
    });

    expect(error?.code).toBe("23514");
    expect(await books(id)).toEqual(before);
  });

  it("says so when the party cannot be read", async () => {
    await expect(
      phone().endPhase(crypto.randomUUID() as GameId, discovery()),
    ).rejects.toThrow(/Lecture de la partie/);
  });
});

describe("open_stage — a manche is opened once", () => {
  it("skips none when a press is sent again after its answer was lost", async () => {
    const id = await startGame("Odin");
    const flaky = phone(losingAnswer("/rpc/open_stage"));

    await expect(flaky.advanceStage(id, 1)).rejects.toThrow(
      /Passage à la manche suivante/,
    );
    await expect(flaky.advanceStage(id, 1)).rejects.toBeInstanceOf(
      TurnMovedError,
    );
    expect(await books(id)).toMatchObject({ turn: 2, round: 2, stage: 2 });
  });

  it("skips none when two phones press together", async () => {
    const id = await startGame("Odin");
    const together = meetingAt("/rpc/open_stage");

    await onlyOneCounts([
      phone(together).advanceStage(id, 1),
      phone(together).advanceStage(id, 1),
    ]);
    expect((await books(id)).stage).toBe(2);
  });
});

describe("stop_game — a phone that is behind stops nothing", () => {
  it.each<{ what: string; shown: Partial<ShownTurn> }>([
    { what: "a turn already played", shown: { turn: 0 } },
    { what: "another generation", shown: { stage: 2 } },
    { what: "another phase", shown: { phase: 1 } },
    { what: "somebody else up", shown: { playerId: null } },
  ])("refuses a phone that shows $what", async ({ shown }) => {
    const id = await startGame("Catan");
    const before = await books(id);

    await expect(
      phone().stop(id, null, { ...firstTurn(), ...shown }),
    ).rejects.toBeInstanceOf(TurnMovedError);
    expect(await books(id)).toEqual(before);

    await phone().stop(id, null, firstTurn());
    await expect(phone().stop(id, null, firstTurn())).rejects.toBeInstanceOf(
      AlreadyEndedError,
    );
  });

  it("still stops for a version of the app that does not say what it shows", async () => {
    const id = await startGame("Catan");
    const { error } = await db().rpc("stop_game", {
      p_game: id,
      p_closing_turn: { ...TEN_SECONDS, staged: false },
    });

    expect(error).toBeNull();
    expect((await books(id)).turns.map(t => t.duration_s)).toEqual([10]);
  });

  it("does not stop a party that was played while its last player passed", async () => {
    const id = await startGame("Everdell");
    const pass: Parameters<GameRepository["advanceTurn"]>[5] = {
      advance: "pass",
      single: true,
      passing: true,
    };

    await phone().advanceTurn(id, 10, 0, 0, 0, pass);
    await phone().advanceTurn(id, 10, 0, 0, 0, pass);

    // The last one in plays from another phone between the read and the stop.
    const late = phone(async (input, init) => {
      if (goesTo(input, "/rpc/stop_game")) {
        await phone().advanceTurn(id, 10, 0, 0, 0, { ...pass, passing: false });
      }

      return fetch(input, init);
    });

    await expect(
      late.advanceTurn(id, 10, 0, 0, 0, pass),
    ).rejects.toBeInstanceOf(TurnMovedError);

    const { data } = await admin
      .from("games")
      .select("status, turn")
      .eq("id", id)
      .single();

    expect(data).toEqual({ status: "ongoing", turn: 4 });
  });
});

describe("dice — a roll is logged once", () => {
  it("rewrites the roll sent again after its answer was lost", async () => {
    const id = await startGame("Catan");
    const player = await userWith(["games.read", "games.updateLive"]);
    const roll = { id: crypto.randomUUID(), value: 7 };

    try {
      const table = createGameRepository(player.db);

      await table.addDiceRoll(id, roll);
      await table.addDiceRoll(id, { ...roll, value: 8 });
      await table.addDiceRoll(id, { id: crypto.randomUUID(), value: 5 });

      const { data } = await admin
        .from("dice_rolls")
        .select("value")
        .eq("game_id", id)
        .order("created_at");

      expect(data).toEqual([{ value: 8 }, { value: 5 }]);
    } finally {
      await player.dispose();
    }
  });
});

describe("who may close a phase, a manche or a party", () => {
  it("refuses an account that may only look, and an anonymous visitor", async () => {
    const id = await startGame("Terraforming Mars");
    const before = await books(id);
    const viewer = await userWith(["games.read"]);
    const calls = (client: ReturnType<typeof db>) => [
      client.rpc("close_phase", {
        p_game: id,
        p_from: {},
        p_phase_key: "discovery",
        p_duration: 20,
        p_next: {
          round: 1,
          stage: 1,
          phase: 1,
          player_id: playerIds[0] ?? null,
        },
      }),
      client.rpc("open_stage", { p_game: id, p_stage: 1 }),
      client.rpc("lock_game_at", { p_game: id, p_from: {} }),
    ];

    try {
      for (const client of [viewer.db, anonClient()]) {
        for (const { error } of await Promise.all(calls(client))) {
          expect(error?.code).toBe("42501");
        }
      }

      const watching = createGameRepository(viewer.db);

      // Not « the game moved »: it did not, and they would press again.
      await expect(watching.endPhase(id, discovery())).rejects.toThrow(
        /Passage à la phase suivante/,
      );
      await expect(watching.advanceStage(id, 1)).rejects.toThrow(
        /Passage à la manche suivante/,
      );
      await expect(
        watching.addDiceRoll(id, { id: crypto.randomUUID(), value: 7 }),
      ).rejects.toThrow(/Enregistrement du lancer/);
      expect(await books(id)).toEqual(before);
    } finally {
      await viewer.dispose();
    }
  });

  it("tells a player the game moved when the party has ended meanwhile", async () => {
    const id = await startGame("Terraforming Mars");
    const player = await userWith(["games.read", "games.updateLive"]);

    try {
      await phone().end(id, playerIds.slice(0, 1));
      const late = await player.db.rpc("open_stage", {
        p_game: id,
        p_stage: 1,
      });

      expect(late.error?.code).toBe("BMTRN");
    } finally {
      await player.dispose();
    }
  });
});
