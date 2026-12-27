import type { SupabaseClient } from "@supabase/supabase-js";
import type { GameId, PlayerId, StageScore } from "@/lib/domain";
import { TurnMovedError } from "@/lib/repositories/errors";
import type { GameRepository } from "@/lib/repositories/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import { NOT_ALLOWED } from "@/lib/supabase/repositories/pg-error-codes";

/**
 * The points, as they are scored live and as they are put right afterwards:
 * a player's running score, a manche's goal, the final totals re-derived and
 * the party's times corrected.
 */
export function gameScores(
  supabase: SupabaseClient<Database>,
): Pick<
  GameRepository,
  "setScore" | "setStageScores" | "rescore" | "correctTime"
> {
  const games = () => supabase.from("games");

  /**
   * Whether the party is known to be over: once it is, it takes no more points
   * from whoever may only write to one being played. A session that could not
   * be renewed is refused the same way, and reads nothing: no answer is a no.
   */
  /* c8 ignore start -- surfaces via e2e */
  async function isOver(id: GameId): Promise<boolean> {
    const { data } = await games().select("status").eq("id", id).maybeSingle();

    return (
      data !== null && data.status !== "ongoing" && data.status !== "scoring"
    );
  }
  /* c8 ignore stop */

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

  return {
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
      /* c8 ignore next 3 -- surfaces via e2e */
      if (error?.code === NOT_ALLOWED && (await isOver(id))) {
        throw new TurnMovedError();
      }

      /* c8 ignore next 3 -- defensive guard: upsert errors surface via e2e */
      if (error) {
        throw new Error(`Enregistrement de la manche: ${error.message}`);
      }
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
  };
}
