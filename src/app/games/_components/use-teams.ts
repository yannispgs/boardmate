"use client";

import { useState } from "react";
import type { GameMode, Player, PlayerId, TeamFormat } from "@/lib/domain";
import {
  dealtTeams,
  seatForTeams,
  seatingAllowed,
  teamsAreValid,
} from "@/lib/game/team-mode";

/** Who is at the table, whatever the seats: the teams belong to that table. */
function tableKey(players: readonly Player[]): string {
  return players
    .map(p => p.id)
    .sort()
    .join("|");
}

/**
 * The mode and teams of a table about to be played or recorded. The teams are
 * forgotten as soon as somebody joins or leaves — they were drawn for another
 * table — and the mode falls back to « Classique » whenever the game has no
 * format for the number of players.
 *
 * `onReseat` receives the table reseated turn about, when the format wants the
 * teams to alternate and a change of teams left teammates side by side.
 */
export function useTeams(
  format: TeamFormat | null,
  players: Player[],
  onReseat: (players: Player[]) => void,
) {
  const [state, setState] = useState<{
    key: string;
    teamOf: Record<PlayerId, number>;
  } | null>(null);

  const key = tableKey(players);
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

    if (seated.playerIds !== ids) {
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

  return { mode, teamOf, teams, valid, change, setMode, allows };
}
