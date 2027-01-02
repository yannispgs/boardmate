import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ExtensionId,
  ExtensionScenarioId,
  GameId,
  GameStage,
  NewFinishedGame,
  NewGame,
  PlayerId,
  TieBreakRecord,
} from "@/lib/domain";
import {
  AlreadyEndedError,
  ScoringLockedError,
  TurnMovedError,
} from "@/lib/repositories/errors";
import type { ClosingTurn, GameRepository } from "@/lib/repositories/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import { toGame } from "./mapping";
import { closingRow, shownRow, TURN_MOVED } from "./turns";

/**
 * The calendar of a game played in stages, as rows. Shared by the launch funnel
 * and by a game entered after the fact: one from the tiles laid on the table,
 * the other from the tiles the table remembers.
 */
function stageRows(stages: readonly GameStage[]) {
  return stages.map(stage => ({
    stage: stage.stage,
    goal_key: stage.goalKey,
    goal_params: stage.goalParams as Json,
    turns: stage.turns,
  }));
}

/** The extensions of a game and the scenario each was played on, as rows. */
function extensionRows(
  extensionIds: readonly ExtensionId[],
  byExtension: Record<string, ExtensionScenarioId | undefined>,
) {
  return extensionIds.map(extensionId => ({
    extension_id: extensionId,
    scenario_id: byExtension[extensionId] ?? null,
  }));
}

/**
 * A party's life outside its turns: created (or entered once finished),
 * launched, stopped for its points, resumed, ended, or removed.
 */
export function gameLifecycle(
  supabase: SupabaseClient<Database>,
  device: string,
): Pick<
  GameRepository,
  | "create"
  | "createFinished"
  | "remove"
  | "launch"
  | "stop"
  | "resume"
  | "end"
  | "endCoop"
  | "endCamps"
> {
  const games = () => supabase.from("games");

  /**
   * Records a finished party through `end_game`, which writes the turn it ends
   * on, the scores and the winners, and closes it last — all in one
   * transaction.
   *
   * Counting the points is a table-wide moment and the screen is open on every
   * phone at once. Two things settle it: the score form is held by one phone
   * (see `claimScoring`, in `./lock`), and a party is `ongoing` once, so the
   * second phone to close it finds it over. No write lands for the phone
   * refused.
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
        score: number | null;
        breakdown?: Record<string, number> | null;
        fate?: string;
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
      p_scores: outcome.scores.map(({ playerId, score, breakdown, fate }) => ({
        player_id: playerId,
        score,
        breakdown: breakdown ?? null,
        ...(fate === undefined ? {} : { fate }),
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

  /** The calendar of a game played in stages, laid out at launch. */
  async function insertStages(gameId: string, stages: readonly GameStage[]) {
    if (stages.length === 0) {
      return;
    }

    const { error } = await supabase
      .from("game_stages")
      .insert(stageRows(stages).map(row => ({ game_id: gameId, ...row })));

    /* c8 ignore next 3 -- defensive guard: the calendar carries no FK the
       caller could get wrong, so a healthy insert doesn't error */
    if (error) {
      throw new Error(`Enregistrement des manches: ${error.message}`);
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
      extensionRows(extensionIds, byExtension).map(row => ({
        game_id: gameId,
        ...row,
      })),
    );
    if (error) {
      throw new Error(`Ajout des extensions: ${error.message}`);
    }
  }

  return {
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

    /**
     * Written by `create_finished_game` in one transaction: a party refused, or
     * cut off midway, leaves no empty finished game for the stats to count. A
     * game played away from the app leaves the same trail as one played in it,
     * when the table remembers that much: what it was played with, and what
     * each manche's goal paid.
     */
    async createFinished(input: NewFinishedGame) {
      const { data: game, error } = await supabase.rpc("create_finished_game", {
        p_boardgame: input.boardgameId,
        p_mode: input.teams ? "teams" : "classic",
        p_ended_at: input.endedAt,
        // A shared victory entered after the fact has no rule trail, but the
        // score recap still needs to know the game ended on an ex æquo. A
        // team or a camp wins as one, though: its members are no tie.
        p_tie_break: (!input.teams &&
        input.winnerIds.length > 1 &&
        input.players.every(p => p.fate === undefined)
          ? { tied: input.winnerIds, steps: [], shared: true }
          : null) as Json,
        p_players: input.players.map((p, index) => ({
          player_id: p.playerId,
          seat_order: p.seatOrder,
          is_winner: input.winnerIds.includes(p.playerId),
          score: p.score === null ? null : Math.round(p.score),
          score_breakdown: p.breakdown ?? null,
          team: input.teams?.[index] ?? null,
          ...(p.fate === undefined ? {} : { fate: p.fate }),
        })),
        p_extensions: extensionRows(
          input.extensionIds ?? [],
          input.scenarioByExtension ?? {},
        ),
        p_stages: stageRows(input.stages ?? []),
        p_stage_scores: (input.stageScores ?? []).map(score => ({
          stage: score.stage,
          player_id: score.playerId,
          points: score.points,
          cleared: score.cleared ?? false,
          hedged: score.hedged ?? false,
        })),
      });
      if (error) {
        throw new Error(`Création de la partie terminée: ${error.message}`);
      }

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

    async stop(id, closingTurn, shown) {
      const { error } = await supabase.rpc("stop_game", {
        p_game: id,
        ...(closingTurn ? { p_closing_turn: closingRow(closingTurn) } : {}),
        ...(shown ? { p_from: shownRow(shown) } : {}),
      });

      if (error?.code === "BMEND") {
        throw new AlreadyEndedError();
      }

      if (error?.code === TURN_MOVED) {
        throw new TurnMovedError();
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

    async endCoop(id: GameId, won: boolean, closingTurn) {
      // Shared outcome: everyone wins together, or no one does.
      await endGame(
        id,
        { winners: [], scores: [], tieBreak: null, coopWon: won },
        closingTurn,
      );
    },

    async endCamps(id: GameId, winnerIds, fates, closingTurn) {
      await endGame(
        id,
        {
          winners: winnerIds,
          scores: fates.map(seat => ({ ...seat, score: null })),
          tieBreak: null,
          coopWon: null,
        },
        closingTurn,
      );
    },
  };
}
