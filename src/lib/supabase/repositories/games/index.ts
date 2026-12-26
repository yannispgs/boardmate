import type { SupabaseClient } from "@supabase/supabase-js";
import { deviceId } from "@/lib/device-id";
import type {
  ExtensionId,
  ExtensionScenarioId,
  GameId,
  GameStage,
  GameStatus,
  NewFinishedGame,
  NewGame,
  PlayerId,
  StageScore,
  TieBreakRecord,
} from "@/lib/domain";
import { requirePublicEnv } from "@/lib/env";
import {
  AlreadyEndedError,
  ScoringLockedError,
} from "@/lib/repositories/errors";
import type {
  ClosingTurn,
  GameRepository,
  ScoringLock,
  Unsubscribe,
} from "@/lib/repositories/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createFreshReadings } from "@/lib/supabase/repositories/fresh-readings";
import { watchRow, watchTable } from "@/lib/supabase/repositories/watch-table";

import { toGame } from "./mapping";
import { gameQueries } from "./queries";
import { closingRow, gameTurns } from "./turns";

/**
 * Supabase-backed `GameRepository`. The only place the Supabase SDK touches
 * games / participations / turn logs. Turn rotation itself is pure domain
 * logic (`@/lib/game/turn`); this adapter only persists its results.
 */
export function createGameRepository(
  supabase: SupabaseClient<Database>,
  device: string = deviceId(),
): GameRepository {
  const games = () => supabase.from("games");
  /** The session's token, for the release sent as the page goes away. */
  let exitToken: string | null = null;
  /**
   * The screens following who holds a score form, by party, told each time
   * this phone's own claim or release on it lands (see
   * {@link watchScoringLock}). A party's set stays once emptied: one per party
   * opened on this phone, which is a handful.
   */
  const lockWatchers = new Map<GameId, Set<() => void>>();

  /** This phone's own claim or release on `id` has landed. */
  function lockWritten(id: GameId) {
    for (const told of lockWatchers.get(id) ?? []) {
      told();
    }
  }

  /**
   * Writes each player's final total, and the detail behind it (`null` clears
   * one). The rows are independent — one per player — so they go out together.
   */
  async function writeScores(
    id: GameId,
    scores: ReadonlyArray<{
      playerId: PlayerId;
      score: number;
      breakdown?: Record<string, number> | null;
    }>,
  ): Promise<void> {
    const results = await Promise.all(
      scores.map(({ playerId, score, breakdown }) =>
        supabase
          .from("game_players")
          .update({
            score: Math.round(score),
            score_breakdown: (breakdown ?? null) as Json,
          })
          .eq("game_id", id)
          .eq("player_id", playerId),
      ),
    );
    const failed = results.find(result => result.error !== null)?.error;

    /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
    if (failed) {
      throw new Error(`Enregistrement des scores: ${failed.message}`);
    }
  }

  /**
   * Records a finished party through `end_game`, which writes the turn it ends
   * on, the scores and the winners, and closes it last — all in one
   * transaction.
   *
   * Counting the points is a table-wide moment and the screen is open on every
   * phone at once. Two things settle it: the score form is held by one phone
   * (see {@link claimScoring}), and a party is `ongoing` once, so the second
   * phone to close it finds it over. No write lands for the phone refused.
   *
   * The scores go in **before** the status, never after: a player's role may
   * write a game while it is played and not once it is over, so scores written
   * after the close reached no row for them — silently.
   */
  async function endGame(
    id: GameId,
    outcome: {
      winners: PlayerId[];
      scores: ReadonlyArray<{
        playerId: PlayerId;
        score: number;
        breakdown?: Record<string, number> | null;
      }>;
      tieBreak: TieBreakRecord | null;
      coopWon: boolean | null;
    },
    closingTurn: ClosingTurn | null | undefined,
  ): Promise<void> {
    const { error } = await supabase.rpc("end_game", {
      p_game: id,
      p_device: device,
      p_winners: outcome.winners,
      p_scores: outcome.scores.map(({ playerId, score, breakdown }) => ({
        player_id: playerId,
        score,
        breakdown: breakdown ?? null,
      })) as Json,
      p_tie_break: outcome.tieBreak as Json,
      ...(outcome.coopWon === null ? {} : { p_coop_won: outcome.coopWon }),
      ...(closingTurn ? { p_closing_turn: closingRow(closingTurn) } : {}),
    });

    if (error?.code === "BMEND") {
      throw new AlreadyEndedError();
    }

    if (error?.code === "BMLCK") {
      throw new ScoringLockedError();
    }

    if (error) {
      throw new Error(`Fin de la partie: ${error.message}`);
    }
  }

  /** Who holds the score form, read off the `games` row, from this phone's side. */
  function lockOf(row: {
    scoring_lock: string | null;
    scoring_locked_at: string | null;
  }): ScoringLock {
    // The hold and its time are set and cleared together.
    if (row.scoring_lock === null || row.scoring_locked_at === null) {
      return { holder: null, lockedAt: null };
    }

    return {
      holder: row.scoring_lock === device ? "me" : "other",
      lockedAt: new Date(row.scoring_locked_at),
    };
  }

  /**
   * The calendar of a game played in stages. Shared by the launch funnel and by
   * a game entered after the fact: both write the same rows, one from the tiles
   * laid on the table, the other from the tiles the table remembers.
   */
  async function insertStages(gameId: string, stages: readonly GameStage[]) {
    if (stages.length === 0) {
      return;
    }

    const { error } = await supabase.from("game_stages").insert(
      stages.map(stage => ({
        game_id: gameId,
        stage: stage.stage,
        goal_key: stage.goalKey,
        goal_params: stage.goalParams as Json,
        turns: stage.turns,
      })),
    );

    /* c8 ignore next 3 -- defensive guard: the calendar carries no FK the
       caller could get wrong, so a healthy insert doesn't error */
    if (error) {
      throw new Error(`Enregistrement des manches: ${error.message}`);
    }
  }

  /** What each player took from each stage's goal (entered at once, after the fact). */
  async function insertStageScores(
    gameId: string,
    scores: readonly StageScore[],
  ) {
    if (scores.length === 0) {
      return;
    }

    const { error } = await supabase.from("game_stage_scores").insert(
      scores.map(score => ({
        game_id: gameId,
        stage: score.stage,
        player_id: score.playerId,
        points: score.points,
        cleared: score.cleared ?? false,
        hedged: score.hedged ?? false,
      })),
    );
    if (error) {
      throw new Error(`Enregistrement des objectifs: ${error.message}`);
    }
  }

  /**
   * Writes what hangs off a game row just created, and takes the row back if
   * any of it is refused: a game the database turned down (a seat on the
   * wrong team, an unknown player…) must not linger as an empty card in the
   * history. The original error is what the caller hears — with a note when
   * the row could not be taken back either (no right to delete), so an empty
   * card left behind is never a silent one.
   */
  async function orDropGame<T>(gameId: string, write: () => Promise<T>) {
    try {
      return await write();
    } catch (error) {
      // Asked back, as a delete RLS refuses removes nothing without erring.
      const { data } = await games().delete().eq("id", gameId).select("id");
      if (data?.length) {
        throw error;
      }

      throw new Error(
        `${(error as Error).message} (la partie vide n'a pas pu être retirée)`,
        { cause: error },
      );
    }
  }

  /** The extensions a game was played with, and the scenario each was played on. */
  async function insertExtensions(
    gameId: string,
    extensionIds: readonly ExtensionId[],
    byExtension: Record<string, ExtensionScenarioId | undefined>,
  ) {
    if (extensionIds.length === 0) {
      return;
    }

    const { error } = await supabase.from("game_extensions").insert(
      extensionIds.map(extensionId => ({
        game_id: gameId,
        extension_id: extensionId,
        scenario_id: byExtension[extensionId] ?? null,
      })),
    );
    if (error) {
      throw new Error(`Ajout des extensions: ${error.message}`);
    }
  }

  return {
    ...gameQueries(supabase),
    ...gameTurns(supabase),

    async create(input: NewGame) {
      const { data: game, error } = await games()
        .insert({
          boardgame_id: input.boardgameId,
          config_id: input.configId,
          config_values: (input.configValues ?? null) as Json,
          current_player_id: input.playerIds[0] ?? null,
          round: 1,
          turn: 1,
          status: "ongoing",
          mode: input.teams ? "teams" : "classic",
          // Opens on its preparation: the table launches it from the play
          // screen. Left to the column's default, it would be launched now.
          play_started_at: null,
          // Only the next party of an evening names its session; left out, the
          // column's default opens a new one, which is what a party played on
          // its own is.
          ...(input.sessionId ? { session_id: input.sessionId } : {}),
        })
        .select("*")
        .single();
      if (error) {
        throw new Error(`Création de la partie: ${error.message}`);
      }

      const rows = input.playerIds.map((playerId, index) => ({
        game_id: game.id,
        player_id: playerId,
        seat_order: index,
        is_winner: false,
        // Seed live-scored games at the starting score so no player is ever left
        // unscored; final-scored / unscored games stay null (entered at the end).
        score: input.initialScore ?? null,
        // Written with the seats, in one insert: the database refuses a seat
        // whose team disagrees with the party's mode.
        team: input.teams?.[index] ?? null,
      }));
      await orDropGame(game.id, async () => {
        const { error: gpError } = await supabase
          .from("game_players")
          .insert(rows);
        if (gpError) {
          throw new Error(`Ajout des joueurs: ${gpError.message}`);
        }

        // The whole calendar is written at launch: its stages' lengths follow
        // from the four goal tiles, which are laid out before anybody plays.
        await insertStages(game.id, input.stages ?? []);
        await insertExtensions(
          game.id,
          input.extensionIds ?? [],
          input.scenarioByExtension ?? {},
        );
      });

      return toGame(game);
    },

    async createFinished(input: NewFinishedGame) {
      const { data: game, error } = await games()
        .insert({
          boardgame_id: input.boardgameId,
          config_id: null,
          config_values: null,
          current_player_id: null,
          round: 1,
          turn: 1,
          status: "ended",
          mode: input.teams ? "teams" : "classic",
          ended_at: input.endedAt,
          // Stamped on the evening it was played, not on the evening it was
          // typed in. Left to the column's `now()` default, a party recalled
          // from last spring opened in September and closed in March — a
          // negative duration, and a card filed under today: « Parties » prints
          // and filters on `started_at`, so the whole history piled onto the
          // day the table caught up on its data entry.
          //
          // Equal to the end rather than guessed backwards from it. The table
          // played it away from the app; how long it took is the one thing
          // nobody wrote down, and a plausible-looking span would be an
          // invention that every average would then take at face value.
          started_at: input.endedAt,
          // A shared victory entered after the fact has no rule trail, but the
          // score recap still needs to know the game ended on an ex æquo. A
          // team wins as one, though: its members are no tie to record.
          tie_break: (!input.teams && input.winnerIds.length > 1
            ? { tied: input.winnerIds, steps: [], shared: true }
            : null) as Json,
        })
        .select("*")
        .single();
      if (error) {
        throw new Error(`Création de la partie terminée: ${error.message}`);
      }

      const rows = input.players.map((p, index) => ({
        game_id: game.id,
        player_id: p.playerId,
        seat_order: p.seatOrder,
        is_winner: input.winnerIds.includes(p.playerId),
        score: p.score === null ? null : Math.round(p.score),
        score_breakdown: (p.breakdown ?? null) as Json,
        team: input.teams?.[index] ?? null,
      }));
      await orDropGame(game.id, async () => {
        const { error: gpError } = await supabase
          .from("game_players")
          .insert(rows);
        if (gpError) {
          throw new Error(`Ajout des joueurs: ${gpError.message}`);
        }

        // A game played away from the app leaves the same trail as one played
        // in it, when the table remembers that much: what it was played with,
        // and what each manche's goal paid.
        await insertExtensions(
          game.id,
          input.extensionIds ?? [],
          input.scenarioByExtension ?? {},
        );
        await insertStages(game.id, input.stages ?? []);
        await insertStageScores(game.id, input.stageScores ?? []);
      });

      return toGame(game);
    },

    async remove(id: GameId) {
      // Turns / players / scores / dice cascade from the games row's FKs.
      const { error } = await games().delete().eq("id", id);
      if (error) {
        throw new Error(`Suppression de la partie: ${error.message}`);
      }
    },

    async launch(id: GameId) {
      // Only a game still setting up is launched: a second phone tapping at
      // the same time finds it already started and leaves its date alone.
      const { error } = await games()
        .update({ play_started_at: new Date().toISOString() })
        .eq("id", id)
        .is("play_started_at", null);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (error) {
        throw new Error(`Lancement de la partie: ${error.message}`);
      }
    },

    async stop(id, closingTurn) {
      const { error } = await supabase.rpc("stop_game", {
        p_game: id,
        ...(closingTurn ? { p_closing_turn: closingRow(closingTurn) } : {}),
      });

      if (error?.code === "BMEND") {
        throw new AlreadyEndedError();
      }

      if (error) {
        throw new Error(`Fin de la partie: ${error.message}`);
      }
    },

    async resume(id) {
      const { data, error } = await supabase.rpc("resume_game", {
        p_game: id,
        p_device: device,
      });

      if (error?.code === "BMEND") {
        throw new AlreadyEndedError(
          "Cette partie a déjà été reprise ou terminée.",
        );
      }

      if (error?.code === "BMLCK") {
        throw new ScoringLockedError(
          "Un autre joueur est en train de saisir les scores.",
        );
      }

      if (error) {
        throw new Error(`Reprise de la partie: ${error.message}`);
      }

      return data;
    },

    async setScore(
      id: GameId,
      playerId: PlayerId,
      score: number,
      round: number,
    ) {
      const rounded = Math.round(score);
      const { error } = await supabase
        .from("game_players")
        .update({ score: rounded })
        .eq("game_id", id)
        .eq("player_id", playerId);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (error) {
        throw new Error(`Enregistrement du score: ${error.message}`);
      }

      // Append to the score history (for the evolution timeline), tagged with
      // the tour it happened in.
      const { error: eventError } = await supabase
        .from("score_events")
        .insert({ game_id: id, player_id: playerId, score: rounded, round });
      /* c8 ignore next 3 -- defensive guard: insert errors surface via e2e */
      if (eventError) {
        throw new Error(`Historique du score: ${eventError.message}`);
      }
    },

    async setStageScores(
      id: GameId,
      stage: number,
      points: Array<Omit<StageScore, "stage">>,
    ) {
      // Upserted on (game, stage, player): re-entering a manche's goal points
      // corrects what was typed instead of stacking a second row beside it.
      const { error } = await supabase.from("game_stage_scores").upsert(
        points.map(entry => ({
          game_id: id,
          stage,
          player_id: entry.playerId,
          points: Math.round(entry.points),
          cleared: entry.cleared ?? false,
          hedged: entry.hedged ?? false,
        })),
        { onConflict: "game_id,stage,player_id" },
      );
      /* c8 ignore next 3 -- defensive guard: upsert errors surface via e2e */
      if (error) {
        throw new Error(`Enregistrement de la manche: ${error.message}`);
      }
    },

    async end(id: GameId, winnerIds, scores, tieBreak, closingTurn) {
      await endGame(
        id,
        {
          winners: winnerIds,
          scores: scores ?? [],
          tieBreak: tieBreak ?? null,
          coopWon: null,
        },
        closingTurn,
      );
    },

    async rescore(id: GameId, winnerIds: PlayerId[], scores, tieBreak) {
      await writeScores(id, scores);

      // The re-derived totals may change who won → reset every flag, then set.
      const { error: resetError } = await supabase
        .from("game_players")
        .update({ is_winner: false })
        .eq("game_id", id);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (resetError) {
        throw new Error(`Réinitialisation du gagnant: ${resetError.message}`);
      }

      const { error: winnerError } = await supabase
        .from("game_players")
        .update({ is_winner: true })
        .eq("game_id", id)
        .in("player_id", winnerIds);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (winnerError) {
        throw new Error(`Enregistrement du gagnant: ${winnerError.message}`);
      }

      const { error: tieError } = await games()
        .update({ tie_break: (tieBreak ?? null) as Json })
        .eq("id", id);
      /* c8 ignore next 3 -- defensive guard: update errors surface via e2e */
      if (tieError) {
        throw new Error(`Enregistrement du départage: ${tieError.message}`);
      }
    },

    async correctTime(id: GameId, correction) {
      const { error } = await supabase.rpc("correct_party_time", {
        p_game: id,
        p_turns: correction.turns as unknown as Json,
        p_phases: correction.phases as unknown as Json,
        p_dates: correction.dates as unknown as Json,
      });

      if (error) {
        throw new Error(`Correction du temps de la partie: ${error.message}`);
      }
    },

    async endCoop(id: GameId, won: boolean, closingTurn) {
      // Shared outcome: everyone wins together, or no one does.
      await endGame(
        id,
        { winners: [], scores: [], tieBreak: null, coopWon: won },
        closingTurn,
      );
    },

    async claimScoring(id, options) {
      // Kept for the request sent as the page goes away, which cannot wait on
      // the session to be read.
      const { data: session } = await supabase.auth.getSession();
      exitToken = session.session?.access_token ?? null;

      const { data, error } = await supabase.rpc("claim_scoring", {
        p_game: id,
        p_device: device,
        p_take_over: options?.takeOver ?? false,
      });
      /* c8 ignore next 3 -- defensive guard: a healthy rpc doesn't error */
      if (error) {
        throw new Error(`Comptage des points: ${error.message}`);
      }

      lockWritten(id);

      const row = data.at(0);

      if (row === undefined || row.status === "ended") {
        throw new AlreadyEndedError();
      }

      return lockOf({
        scoring_lock: row.holder,
        scoring_locked_at: row.locked_at,
      });
    },

    async releaseScoring(id) {
      const { error } = await supabase.rpc("release_scoring", {
        p_game: id,
        p_device: device,
      });
      /* c8 ignore next 3 -- defensive guard: a healthy rpc doesn't error */
      if (error) {
        throw new Error(`Comptage des points: ${error.message}`);
      }

      lockWritten(id);
    },

    /* c8 ignore start -- fires as the page unloads, exercised manually */
    releaseScoringOnExit(id) {
      if (exitToken === null) {
        return;
      }

      const { supabaseUrl, supabaseAnonKey } = requirePublicEnv();

      void fetch(`${supabaseUrl}/rest/v1/rpc/release_scoring`, {
        method: "POST",
        keepalive: true,
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${exitToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_game: id, p_device: device }),
      });
    },
    /* c8 ignore stop */

    /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
    watchLaunch(id, onLaunched) {
      let live = true;
      const launched = (row: { play_started_at: unknown } | null) => {
        if (live && row && row.play_started_at !== null) {
          onLaunched();
        }
      };

      const stop = watchRow(
        supabase,
        "games",
        id,
        row => launched(row as { play_started_at: unknown }),
        // A launch made while the channel was still joining is never told:
        // the row is read again once it has.
        () => {
          void games()
            .select("play_started_at")
            .eq("id", id)
            .single()
            .then(({ data }) => launched(data));
        },
      );

      return () => {
        live = false;
        stop();
      };
    },
    /* c8 ignore stop */

    /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
    watchStatus(id, onChange) {
      // A change only says that the row moved: the status it carries may be
      // long gone by the time it lands — a turn played before a stop can
      // arrive after the party is over. What is called back is the status
      // read now; the one carried only if that read fails, which beats
      // following nothing. The row is read once the channel has joined too:
      // a stop made while it was joining is never told.
      let live = true;

      const read = (carried?: GameStatus) => {
        void games()
          .select("status")
          .eq("id", id)
          .single()
          .then(({ data }) => {
            const status = (data?.status as GameStatus | undefined) ?? carried;

            if (live && status !== undefined) {
              onChange(status);
            }
          });
      };

      const stop = watchRow(
        supabase,
        "games",
        id,
        row => read(row.status as GameStatus),
        () => read(),
      );

      return () => {
        live = false;
        stop();
      };
    },
    /* c8 ignore stop */

    watchScoringLock(id, onChange) {
      // Who holds the form is always read off the row, never taken from a
      // change: a change may land long after the row moved again — the stop
      // that came just before this phone's claim arrives after the claim's
      // answer, and would hand the form back to nobody.
      //
      // So is a reading: one that set out before this phone's own claim or
      // release landed may predate it, and one older than a reading already
      // shown is behind it. Both are dropped; a fresh one goes out as this
      // phone's own write lands.
      let live = true;
      const readings = createFreshReadings();

      const read = () => {
        const fresh = readings.ask();

        void games()
          .select("scoring_lock, scoring_locked_at")
          .eq("id", id)
          .single()
          .then(({ data }) => {
            if (!live || !data || !fresh()) {
              return;
            }

            onChange(lockOf(data));
          });
      };

      const written = () => {
        readings.wrote();
        read();
      };
      const watchers = lockWatchers.get(id) ?? new Set<() => void>();

      // Who holds it now, for a phone opening the party mid-count — then on
      // every change from there on, and each time the channel (re)joins.
      lockWatchers.set(id, watchers);
      watchers.add(written);
      read();

      /* c8 ignore start -- fires on a Realtime change, exercised via e2e */
      const stop = watchRow(supabase, "games", id, read, read);
      /* c8 ignore stop */

      return () => {
        live = false;
        watchers.delete(written);
        stop();
      };
    },

    /* c8 ignore next 3 -- Realtime channel glue, exercised via e2e/manual */
    subscribe(onChange: () => void): Unsubscribe {
      return watchTable(supabase, "games", onChange);
    },
  };
}
