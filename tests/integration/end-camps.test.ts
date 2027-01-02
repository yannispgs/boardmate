import { describe, expect, it } from "vitest";

import type { BoardgameId, GameId, PlayerId } from "@/lib/domain";
import { boardgameInputOf, formStateOf } from "@/lib/game/boardgame-form";
import { AlreadyEndedError } from "@/lib/repositories/errors";
import { createBoardgameRepository } from "@/lib/supabase/repositories/boardgames";

import { localSql } from "./db";
import { seatTable } from "./table";

// A party won by a camp (Cerbère): the fate each player met, and the winners
// it makes, through both functions that write a finished party.

const { admin, playerIds, db, phone, startGame } = seatTable();

const CERBERE = "Cerbère";

/** One seat's ending, as the app hands it over. */
const met = (seat: number, fate: string) => ({
  playerId: playerIds[seat],
  fate,
});

/** What the books say of each seat, in seat order. */
async function seats(id: GameId) {
  const { data } = await admin
    .from("game_players")
    .select("player_id, is_winner, score, score_breakdown, end_fate")
    .eq("game_id", id)
    .order("seat_order");

  return data ?? [];
}

/** Ends a party the way a phone does, `scores` being sent as they are. */
function endGame(id: GameId, scores: Array<Record<string, unknown>>) {
  return db().rpc("end_game", {
    p_game: id,
    p_device: crypto.randomUUID(),
    p_winners: [playerIds[0]],
    p_scores: scores as never,
  });
}

describe("end_game, with and without a fate", () => {
  it("writes each player's fate, with no score", async () => {
    const id = await startGame(CERBERE);
    const { error } = await endGame(id, [
      {
        player_id: playerIds[0],
        score: null,
        breakdown: null,
        fate: "escaped",
      },
      { player_id: playerIds[1], score: null, breakdown: null, fate: "lost" },
    ]);

    expect(error).toBeNull();
    expect(
      (await seats(id)).map(s => [s.is_winner, s.score, s.end_fate]),
    ).toEqual([
      [true, null, "escaped"],
      [false, null, "lost"],
      [false, null, null],
    ]);
  });

  it("records a scored party sent by an app that knows no fate", async () => {
    const id = await startGame("Catan");
    const { error } = await endGame(
      id,
      playerIds.map((player_id, i) => ({
        player_id,
        score: 10.4 - i,
        breakdown: i === 0 ? { routes: 10 } : null,
      })),
    );

    expect(error).toBeNull();
    expect(await seats(id)).toEqual(
      playerIds.map((player_id, i) => ({
        player_id,
        is_winner: i === 0,
        score: 10 - i,
        score_breakdown: i === 0 ? { routes: 10 } : null,
        end_fate: null,
      })),
    );
  });

  it("keeps its rights: the caller's own, and nobody's without an account", () => {
    const rights = localSql(`
      select p.proname, p.prosecdef, array_to_string(p.proconfig, ','),
             has_function_privilege('anon', p.oid, 'execute'),
             has_function_privilege('authenticated', p.oid, 'execute')
        from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and p.proname in ('end_game', 'create_finished_game')
       order by 1;
    `);

    expect(rights.split("\n")).toEqual([
      'create_finished_game|f|search_path=""|f|t',
      'end_game|f|search_path=""|f|t',
    ]);
  });
});

describe("games adapter — a party won by a camp", () => {
  it("records the fates and the winners, never as an ex æquo", async () => {
    const id = await startGame(CERBERE);

    await phone().endCamps(
      id,
      [playerIds[0], playerIds[1]],
      [met(0, "cerberus"), met(1, "late_cerberus"), met(2, "lost")],
    );

    const party = await phone().getPopulated(id);

    expect(party?.status).toBe("ended");
    expect(party?.tieBreak).toBeNull();
    expect(party?.players.map(p => [p.isWinner, p.endFate])).toEqual([
      [true, "cerberus"],
      [true, "late_cerberus"],
      [false, "lost"],
    ]);

    const record = (await phone().listStats()).find(r => r.gameId === id);

    expect(record?.camps).toBe(true);
    expect(record?.players.filter(p => p.isWinner)).toHaveLength(2);
  });

  it("records a camp that won with nobody in it", async () => {
    const id = await startGame(CERBERE);

    await phone().endCamps(
      id,
      [],
      playerIds.map((_id, i) => met(i, "lost")),
    );

    const party = await phone().getPopulated(id);

    expect(party?.status).toBe("ended");
    expect(party?.players.some(p => p.isWinner)).toBe(false);
  });

  it("refuses a party somebody has already recorded", async () => {
    const id = await startGame(CERBERE);
    const lost = playerIds.map((_id, i) => met(i, "lost"));

    await phone().endCamps(id, [], lost);

    await expect(phone().endCamps(id, [], lost)).rejects.toThrow(
      AlreadyEndedError,
    );
  });

  it("writes the same thing for a party entered after the fact", async () => {
    const { data: cerbere } = await admin
      .from("boardgames")
      .select("id")
      .eq("name", CERBERE)
      .single();
    const game = await phone().createFinished({
      boardgameId: cerbere?.id as BoardgameId,
      endedAt: "2026-12-20T20:00:00Z",
      winnerIds: [playerIds[0], playerIds[1]],
      players: ["cerberus", "late_cerberus", "lost"].map((fate, i) => ({
        playerId: playerIds[i] as PlayerId,
        seatOrder: i,
        score: null,
        breakdown: null,
        fate,
      })),
    });

    try {
      const party = await phone().getPopulated(game.id);

      expect(party?.tieBreak).toBeNull();
      expect(party?.players.map(p => [p.isWinner, p.endFate])).toEqual([
        [true, "cerberus"],
        [true, "late_cerberus"],
        [false, "lost"],
      ]);
    } finally {
      await admin.from("games").delete().eq("id", game.id);
    }
  });
});

describe("Cerbère in the catalogue", () => {
  const boardgames = () => createBoardgameRepository(db());

  it("is a timed game of turns, won by a camp and by no points", async () => {
    const cerbere = (await boardgames().list()).find(b => b.name === CERBERE);

    expect(cerbere).toMatchObject({
      kind: "competitive",
      turnMode: "sequential",
      timed: true,
      minPlayers: 3,
      maxPlayers: 7,
      roundLimit: null,
      scoring: null,
    });
    expect(cerbere?.endCamps?.camps.map(c => c.title)).toEqual([
      "Victoire des aventuriers",
      "Victoire des Cerbères",
    ]);
    expect(
      cerbere?.endCamps?.fates.map(f => [f.label, f.teases?.length]),
    ).toEqual([
      ["Échappé", undefined],
      ["Cerbère", undefined],
      ["Cerbère de la dernière heure", 4],
      ["Perdu", undefined],
    ]);
  });

  it("keeps its camps through a save of the boardgame editor", async () => {
    const all = await boardgames().list();
    const endCamps = all.find(b => b.name === CERBERE)?.endCamps;
    const copy = await boardgames().create({
      name: `Camps ${Date.now().toString(36)}`,
    });

    try {
      await admin
        .from("boardgames")
        .update({ end_camps: endCamps as never })
        .eq("id", copy.id);

      const opened = await boardgames().get(copy.id);
      const saved = await boardgames().update(
        copy.id,
        boardgameInputOf(
          { ...formStateOf(opened), maxPlayers: "6" },
          null,
          null,
        ),
      );

      expect(saved.maxPlayers).toBe(6);
      expect(saved.endCamps).toEqual(endCamps);
    } finally {
      await admin.from("boardgames").delete().eq("id", copy.id);
    }
  });
});
