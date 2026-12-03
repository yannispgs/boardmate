"use client";

import { useEffect, useRef, useState } from "react";
import type { PopulatedGame } from "@/lib/domain";
import { isPreparing } from "@/lib/game/preparation";
import type { UseTurnTimer } from "@/lib/hooks/use-turn-timer";
import { getGameRepository } from "@/lib/repositories";
import type { PlayGame } from "./use-play-game";

export interface Preparation {
  /** The table is still setting the game up: nothing is played yet. */
  preparing: boolean;
  /** Ends the preparation and starts the first turn. */
  launch: () => void;
}

/**
 * The preparation every game opens on: the table sets the box up, the clock
 * holds at the full turn, and « Lancer la partie » starts the first one. The
 * launch is shown at once on the phone that taps it, before the write lands,
 * and given back if the write fails.
 *
 * Call it before anything that freezes the clock: the reset it runs at the
 * launch lets go of the clock, and effects run in the order they are declared,
 * so a freeze declared after it gets the last word.
 */
export function usePreparation(
  game: PopulatedGame,
  play: PlayGame,
  timer: UseTurnTimer,
): Preparation {
  const [launching, setLaunching] = useState(false);
  const preparing = isPreparing(game) && !launching;

  // The first turn is timed from the launch, on this phone or on another one:
  // whatever the clock ran while it was held does not belong to anybody.
  const wasPreparing = useRef(preparing);
  const { reset } = timer;
  useEffect(() => {
    if (wasPreparing.current && !preparing) {
      reset();
    }
    wasPreparing.current = preparing;
  }, [preparing, reset]);

  // Another phone may launch it: this one follows rather than sit on
  // « Préparation » until somebody taps here too.
  const { reload } = play;
  useEffect(() => {
    if (!preparing) {
      return;
    }

    return getGameRepository().watchLaunch(game.id, () => void reload());
  }, [preparing, game.id, reload]);

  async function launch() {
    setLaunching(true);

    const launched = await play.run(
      "Impossible de lancer la partie.",
      async () => {
        await getGameRepository().launch(game.id);
        await play.reload();
      },
    );

    if (!launched) {
      setLaunching(false);
    }
  }

  return { preparing, launch: () => void launch() };
}
