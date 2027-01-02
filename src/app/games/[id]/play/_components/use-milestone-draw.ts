"use client";

import { useState } from "react";

import type { MilestoneClaim, PopulatedGame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import {
  type DrawChoice,
  drawChoices,
  drawnMilestone,
  milestoneWords,
} from "@/lib/game/milestones";
import { getBoardgameRepository, getGameRepository } from "@/lib/repositories";
import { DuplicateNameError } from "@/lib/repositories/errors";

import type { PlayGame } from "./use-play-game";

/** What the table types in for a milestone the list does not hold yet. */
export interface TypedMilestone {
  label: string;
  hint: string;
  points: number;
}

/** The milestones a party draws, and how it picks them. */
export interface MilestoneDraw {
  /** Every one it could draw, by name. */
  choices: DrawChoice[];
  /** How many are on the table. */
  picked: number;
  /** How many a party plays with. */
  size: number;
  /** What the game calls one, singular (« Événement »). */
  label: string;
  busy: boolean;
  error: string | null;
  toggle: (key: string, drawn: boolean) => Promise<void>;
  /**
   * Adds one to the game's list, and to this party while there is room.
   * Returns what went wrong, or null.
   */
  add: (typed: TypedMilestone) => Promise<string | null>;
}

/**
 * The draw of a game that plays with a few milestones out of many (Everdell's
 * special events). Null for a game that offers all of its own every time, and
 * for one that has none.
 */
export function useMilestoneDraw(
  game: PopulatedGame,
  play: PlayGame,
  claims: MilestoneClaim[],
): MilestoneDraw | null {
  const games = getGameRepository();
  const boardgames = getBoardgameRepository();
  const [adding, setAdding] = useState(false);
  const spec = game.boardgame.milestones;
  const draw = game.milestoneDraw ?? [];

  if (spec?.draw === undefined) {
    return null;
  }

  const size = spec.draw;
  const words = milestoneWords(spec.label);

  async function toggle(key: string, drawn: boolean) {
    const failure = "Ce choix n'a pas été enregistré.";
    const done = await play.run(failure, () =>
      games.drawMilestone(game.id, key, drawn),
    );

    // Read again either way: most often, it was refused because another phone
    // changed the draw. That read clears the message, so it is put back.
    if ((await play.reload()) && !done) {
      play.setError(failure);
    }
  }

  async function add(typed: TypedMilestone): Promise<string | null> {
    const entry = drawnMilestone(typed);

    if (entry === null) {
      return "Donne-lui un nom.";
    }

    setAdding(true);

    try {
      await boardgames.addDrawnMilestone(game.boardgame.id, entry);
    } catch (cause) {
      if (cause instanceof DuplicateNameError) {
        return `Il y a déjà un ${words.one} de ce nom dans la liste.`;
      }

      reportError(cause, "milestone-add");

      return `Impossible d'ajouter ${words.the}.`;
    } finally {
      setAdding(false);
    }

    if (draw.length < size) {
      await toggle(entry.key, true);
    } else {
      await play.reload();
    }

    return null;
  }

  return {
    choices: drawChoices(spec, draw, claims),
    picked: draw.length,
    size,
    label: spec.label,
    busy: play.busy || adding,
    error: play.error,
    toggle,
    add,
  };
}
