"use client";

import { useState } from "react";

import type { MilestoneClaim, PopulatedGame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import {
  type DrawChoice,
  drawChoices,
  drawnMilestone,
  milestoneWords,
  nameIssue,
  type TypedMilestone,
  trimmed,
} from "@/lib/game/milestones";
import { getBoardgameRepository, getGameRepository } from "@/lib/repositories";
import {
  DuplicateNameError,
  MilestoneInUseError,
} from "@/lib/repositories/errors";

import type { PlayGame } from "./use-play-game";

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
  /**
   * Puts one of the list right, for every party. Returns what went wrong, or
   * null.
   */
  edit: (key: string, typed: TypedMilestone) => Promise<string | null>;
  /**
   * Takes one out of the list, when no party has met it. Returns what went
   * wrong, or null.
   */
  remove: (key: string) => Promise<string | null>;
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
  const [writing, setWriting] = useState(false);
  const spec = game.boardgame.milestones;
  const draw = game.milestoneDraw ?? [];

  if (spec?.draw === undefined) {
    return null;
  }

  const size = spec.draw;
  const { catalogue } = spec;
  const words = milestoneWords(spec.label);
  const taken = `Il y a déjà un ${words.one} de ce nom dans la liste.`;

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

  /** Changes the game's list. Returns what went wrong, or null. */
  async function write(
    persist: () => Promise<void>,
    failure: string,
  ): Promise<string | null> {
    setWriting(true);

    try {
      await persist();

      return null;
    } catch (cause) {
      if (cause instanceof DuplicateNameError) {
        return taken;
      }

      if (cause instanceof MilestoneInUseError) {
        return `${failure} Il a déjà servi dans une partie.`;
      }

      reportError(cause, "milestone-list");

      return failure;
    } finally {
      setWriting(false);
    }
  }

  /** Why the name typed will not do, or null. */
  function refusedName(label: string, own?: string): string | null {
    const issue = nameIssue(label, catalogue, own);

    if (issue === null) {
      return null;
    }

    return issue === "empty" ? "Donne-lui un nom." : taken;
  }

  async function add(typed: TypedMilestone): Promise<string | null> {
    const entry = drawnMilestone(typed, catalogue);
    const refused =
      refusedName(typed.label) ??
      (await write(
        () => boardgames.addDrawnMilestone(game.boardgame.id, entry),
        `Impossible d'ajouter ${words.the}.`,
      ));

    if (refused !== null) {
      return refused;
    }

    if (draw.length < size) {
      await toggle(entry.key, true);
    } else {
      await play.reload();
    }

    return null;
  }

  async function edit(
    key: string,
    typed: TypedMilestone,
  ): Promise<string | null> {
    const refused =
      refusedName(typed.label, key) ??
      (await write(
        () =>
          boardgames.editDrawnMilestone(game.boardgame.id, {
            key,
            ...trimmed(typed),
          }),
        `Impossible de modifier ${words.the}.`,
      ));

    if (refused === null) {
      await play.reload();
    }

    return refused;
  }

  async function remove(key: string): Promise<string | null> {
    const refused = await write(
      () => boardgames.removeDrawnMilestone(game.boardgame.id, key),
      `Impossible de supprimer ${words.the}.`,
    );

    if (refused === null) {
      await play.reload();
    }

    return refused;
  }

  return {
    choices: drawChoices(spec, draw, claims),
    picked: draw.length,
    size,
    label: spec.label,
    busy: play.busy || writing,
    error: play.error,
    toggle,
    add,
    edit,
    remove,
  };
}
