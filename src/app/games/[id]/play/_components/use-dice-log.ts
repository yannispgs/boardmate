"use client";

import { useRef, useState } from "react";
import type { PopulatedGame } from "@/lib/domain";
import { getGameRepository } from "@/lib/repositories";
import type { DiceTap } from "@/lib/repositories/types";
import type { PlayGame } from "./use-play-game";

const NOT_SAVED = "Impossible d'enregistrer le lancer.";

export interface DiceLog {
  /** The rolled values in order, owned locally so a tap shows instantly. */
  rolls: number[];
  /** A tap was refused because the per-turn cap is reached; shown until the
   * next turn. */
  capNotice: boolean;
  roll: (value: number) => Promise<void>;
}

/** The dice tracking log (Catan): one tap per roll, appended and persisted. */
export function useDiceLog(game: PopulatedGame, play: PlayGame): DiceLog {
  const repo = getGameRepository();
  // Rolls only ever append, so the copy seeded here stays authoritative across
  // the reloads a turn brings.
  const [taps, setTaps] = useState<DiceTap[]>(() =>
    // Already saved, so never sent again: their rank is enough to name them.
    game.diceRolls.map(({ value }, rank) => ({ id: `saved-${rank}`, value })),
  );
  // The ids of taps that failed. The next one takes such an id over: if only
  // the answer was lost, it rewrites that roll rather than adding a second.
  const unsettled = useRef<string[]>([]);
  const [capNotice, setCapNotice] = useState(false);

  // The notice lasts only until the next turn, which raises the cap with it —
  // adjusted while rendering rather than in an effect, so the notice is already
  // gone on the first paint of the new turn.
  const turn = game.turn;
  const [noticeTurn, setNoticeTurn] = useState(turn);

  if (noticeTurn !== turn) {
    setNoticeTurn(turn);
    setCapNotice(false);
  }

  async function roll(value: number) {
    // Cap the log at the number of player-turns played so far: it lets you
    // backfill missed rolls yet stops a stuck button from flooding the data.
    // Tapping past the cap records nothing and surfaces the explanation (only
    // then — not merely on reaching the cap).
    if (taps.length >= turn) {
      setCapNotice(true);

      return;
    }

    const tap = { id: unsettled.current.shift() ?? crypto.randomUUID(), value };

    setTaps(now => [...now, tap]);

    const kept = await play.report(NOT_SAVED, () =>
      repo.addDiceRoll(game.id, tap),
    );

    // Off the log again, so that what it shows is what the table has to retap.
    if (!kept) {
      unsettled.current.push(tap.id);
      setTaps(now => now.filter(t => t.id !== tap.id));
    } else if (unsettled.current.length === 0) {
      // Every roll is in: left up, the message would have one tapped twice.
      play.setError(now => (now === NOT_SAVED ? null : now));
    }
  }

  return { rolls: taps.map(t => t.value), capNotice, roll };
}
