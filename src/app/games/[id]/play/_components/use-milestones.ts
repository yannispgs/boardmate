"use client";

import { useRef, useState } from "react";
import type { MilestoneClaim, PlayerId, PopulatedGame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { milestoneWords } from "@/lib/game/milestones";
import { getGameRepository } from "@/lib/repositories";
import { AlreadyClaimedError } from "@/lib/repositories/errors";

export interface MilestoneLog {
  /** Who holds what, owned locally so a tap shows instantly. */
  claims: MilestoneClaim[];
  /** A claim is being written: no second tap until this one has landed. */
  busy: boolean;
  /** Why the last tap didn't take, `null` when everything went through. */
  error: string | null;
  /** Hands a milestone to a player, or to nobody with `null`. */
  setHolder: (milestoneKey: string, playerId: PlayerId | null) => Promise<void>;
  /** Sets what a claim is worth, for an event whose points vary. */
  setPoints: (milestoneKey: string, points: number) => void;
}

/**
 * The milestones taken during the game (Terraforming Mars): given to a player
 * by picking his name, taken back by picking nobody, each stamped with the
 * generation it was claimed in.
 *
 * The list is held here and updated before the write lands, so the table sees
 * the milestone change hands at the moment somebody says they take it. A
 * refused claim — the milestone was already somebody else's — puts the list
 * back and says so, rather than leaving the screen telling a lie the board
 * disagrees with.
 */
export function useMilestones(game: PopulatedGame): MilestoneLog {
  const repo = getGameRepository();
  const [claims, setClaims] = useState<MilestoneClaim[]>(
    () => game.milestoneClaims,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The points being written, one figure after the other: the arrows are tapped
  // faster than the writes land, and the last figure has to be the last in.
  const pointsWritten = useRef(Promise.resolve());
  const words = milestoneWords(game.boardgame.milestones?.label ?? "Jalon");

  /**
   * Shows the new list at once, writes it, and puts the old one back if the
   * write is refused — the panel never keeps a claim the database rejected.
   */
  async function write(
    next: MilestoneClaim[],
    failure: string,
    persist: () => Promise<void>,
  ) {
    const before = claims;

    setClaims(next);
    setError(null);
    setBusy(true);

    try {
      await persist();
    } catch (cause) {
      setClaims(before);

      if (cause instanceof AlreadyClaimedError) {
        setError(`${capitalized(words.this)} vient d'être pris.`);
      } else {
        reportError(cause, "milestones");
        setError(failure);
      }
    } finally {
      setBusy(false);
    }
  }

  /**
   * Takes a claim back once its points are written: a figure landing later
   * would find no row, or the next holder's.
   */
  async function release(milestoneKey: string) {
    await pointsWritten.current;
    await repo.releaseMilestone(game.id, milestoneKey);
  }

  async function setHolder(milestoneKey: string, playerId: PlayerId | null) {
    const held = claims.find(c => c.milestoneKey === milestoneKey);
    const without = claims.filter(c => c.milestoneKey !== milestoneKey);

    if (playerId === null) {
      await write(without, `Impossible de retirer ${words.the}.`, () =>
        release(milestoneKey),
      );

      return;
    }

    await write(
      // Points typed in by hand are the event's, not the player's: they follow
      // it to whoever it is corrected to.
      [...without, { ...held, playerId, milestoneKey, stage: game.stage }],
      `Impossible d'attribuer ${words.the}.`,
      async () => {
        // Naming somebody else on a milestone already given is a correction of
        // a misheard name, so it goes out and comes back rather than being
        // updated in place: the claim keeps its meaning — an insert nobody else
        // won — and the unique key still settles two phones claiming at once.
        if (held !== undefined) {
          await release(milestoneKey);
        }

        await repo.claimMilestone(
          game.id,
          playerId,
          milestoneKey,
          held?.points,
        );
      },
    );
  }

  function setPoints(milestoneKey: string, points: number) {
    setError(null);
    setClaims(current =>
      current.map(c =>
        c.milestoneKey === milestoneKey ? { ...c, points } : c,
      ),
    );

    pointsWritten.current = pointsWritten.current
      .then(() => repo.setMilestonePoints(game.id, milestoneKey, points))
      .catch(cause => {
        reportError(cause, "milestones");
        // The figure stays as typed: it is still what the sheet should open on.
        setError("Les points n'ont pas été enregistrés.");
      });
  }

  return { claims, busy, error, setHolder, setPoints };
}

/** The word a sentence opens on. */
function capitalized(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}
