"use client";

import { useState } from "react";
import type { GameMode, Player, PlayerId, TeamFormat } from "@/lib/domain";
import {
  dealtTeams,
  seatForTeams,
  seatingAllowed,
  teamsAreValid,
} from "@/lib/game/team-mode";

/**
 * What the teams were drawn for: this game, in this format, at this table
 * whatever the seats. Change any of them and the teams no longer mean anything
 * — a team number past the new format's count would hide its player.
 */
function teamsKey(
  scope: string,
  format: TeamFormat | null,
  players: readonly Player[],
): string {
  const table = players
    .map(p => p.id)
    .sort((a, b) => a.localeCompare(b))
    .join("|");
  const shape =
    format === null
      ? "none"
      : `${format.players}/${format.teams}/${format.alternateSeats}`;

  return `${scope}#${shape}#${table}`;
}

/** Whether two seatings put the same players in the same seats. */
function sameSeats(a: readonly PlayerId[], b: readonly PlayerId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export type TeamPick = ReturnType<typeof useTeams>;

/**
 * The mode and teams of a table about to be played or recorded. The teams are
 * forgotten as soon as the game (`scope`), its format or the players at the
 * table change — they were drawn for another table — and the mode falls back
 * to « Classique » whenever the game has no format for the number of players.
 *
 * `onReseat` receives the table reseated turn about, when the format wants the
 * teams to alternate and a change of teams left teammates side by side.
 */
export function useTeams(
  scope: string,
  format: TeamFormat | null,
  players: Player[],
  onReseat: (players: Player[]) => void,
) {
  const [state, setState] = useState<{
    key: string;
    teamOf: Record<PlayerId, number>;
  } | null>(null);

  const key = teamsKey(scope, format, players);
  const teamOf = format !== null && state?.key === key ? state.teamOf : null;
  const mode: GameMode = teamOf === null ? "classic" : "teams";
  const teams = teamOf === null ? undefined : players.map(p => teamOf[p.id]);
  const valid =
    format === null || teams === undefined || teamsAreValid(format, teams);

  function change(next: Record<PlayerId, number>) {
    setState({ key, teamOf: next });

    if (format === null) {
      return;
    }

    const ids = players.map(p => p.id);
    const seated = seatForTeams(
      format,
      ids,
      ids.map(id => next[id]),
    );

    if (!sameSeats(seated.playerIds, ids)) {
      onReseat(
        seated.playerIds.flatMap(id => players.filter(p => p.id === id)),
      );
    }
  }

  function setMode(next: GameMode) {
    if (next === "classic" || format === null) {
      setState(null);

      return;
    }

    const dealt = dealtTeams(players.length, format.teams);
    change(Object.fromEntries(players.map((p, i) => [p.id, dealt[i]])));
  }

  /** Whether the table may be seated in this order with the teams as drawn. */
  function allows(order: readonly Player[]): boolean {
    return (
      format === null ||
      teamOf === null ||
      seatingAllowed(
        format,
        order.map(p => teamOf[p.id]),
      )
    );
  }

  return { format, mode, teamOf, teams, valid, change, setMode, allows };
}
