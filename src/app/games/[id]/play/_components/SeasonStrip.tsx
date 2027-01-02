"use client";

import { useState } from "react";

import type { PlayerId, PopulatedGame } from "@/lib/domain";
import { seasonSeats, seasonsOf } from "@/lib/game/seasons";
import { getGameRepository } from "@/lib/repositories";

import { SeasonDialog } from "./SeasonDialog";
import { SeasonSeatCardList } from "./SeasonSeatCardList";
import type { PlayGame } from "./use-play-game";

/**
 * Where every player is in the year, over the turn's buttons: their season and
 * their own number of turns, everybody's at once and not only the one who is up —
 * nobody goes round the table in step in such a game. Nothing for a game with
 * no seasons.
 *
 * A season is opened from the turn controls. One that was forgotten is set here
 * by hand, a tap on the player away, and no turn moves.
 */
export function SeasonStrip({
  game,
  play,
}: Readonly<{ game: PopulatedGame; play: PlayGame }>) {
  const repo = getGameRepository();
  const [correcting, setCorrecting] = useState<PlayerId | null>(null);
  const seasons = seasonsOf(game.boardgame.stages);
  const seats = seasonSeats(game);
  const seat = seats.find(s => s.id === correcting);

  if (seats.length === 0) {
    return null;
  }

  async function correct(id: PlayerId, season: number) {
    setCorrecting(null);

    await play.run("Impossible de changer la saison.", async () => {
      await repo.setPlayerSeason(game.id, id, season);
      await play.reload();
    });
  }

  return (
    <>
      <SeasonSeatCardList
        seats={seats}
        seasons={seasons}
        disabled={play.busy}
        onCorrect={setCorrecting}
      />

      {seat === undefined ? null : (
        <SeasonDialog
          name={seat.name}
          seasons={seasons}
          season={seat.season}
          onPick={season => void correct(seat.id, season)}
          onClose={() => setCorrecting(null)}
        />
      )}
    </>
  );
}
