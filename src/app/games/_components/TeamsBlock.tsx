"use client";

import type { GameMode, Player, PlayerId, TeamFormat } from "@/lib/domain";
import { randomFraction } from "@/lib/game/first-player-wheel";
import {
  nextTeam,
  seatsTurnAbout,
  shuffledTeams,
  teamSizeRule,
  teamsAreValid,
} from "@/lib/game/team-mode";
import type { TeamPick } from "./use-teams";

const segmentClass =
  "flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition aria-pressed:bg-indigo-600 aria-pressed:text-white";

/**
 * Everyone for himself or in teams, offered only when the game has a team
 * format for the number of players at the table.
 */
export function ModeChoice({
  mode,
  onChange,
}: Readonly<{ mode: GameMode; onChange: (mode: GameMode) => void }>) {
  return (
    <fieldset
      aria-label="Mode de jeu"
      className="flex min-w-0 gap-1 rounded-lg border border-black/10 p-1 dark:border-white/10"
    >
      <button
        type="button"
        aria-pressed={mode === "classic"}
        onClick={() => onChange("classic")}
        className={segmentClass}
      >
        Classique
      </button>
      <button
        type="button"
        aria-pressed={mode === "teams"}
        onClick={() => onChange("teams")}
        className={segmentClass}
      >
        Par équipes
      </button>
    </fieldset>
  );
}

/** What the format adds to « tap a player »: its seating, or its free sizes. */
function formatHint(format: TeamFormat): string {
  if (format.uneven) {
    return " Les équipes peuvent être de tailles différentes.";
  }

  return seatsTurnAbout(format)
    ? " Les équipes jouent en alternance autour de la table."
    : "";
}

/**
 * Who plays with whom: one column per team, a tap on a player moving him on to
 * the next team, and a random draw. Seats are not handled here — the caller
 * reseats the table when the format wants the teams turn about.
 */
export function TeamsBlock({
  format,
  players,
  teamOf,
  onChange,
}: Readonly<{
  format: TeamFormat;
  /** The table in seat order. */
  players: Player[];
  teamOf: Readonly<Record<PlayerId, number>>;
  onChange: (teamOf: Record<PlayerId, number>) => void;
}>) {
  const teams = players.map(p => teamOf[p.id] ?? 1);
  const valid = teamsAreValid(format, teams);
  const numbers = Array.from({ length: format.teams }, (_, i) => i + 1);

  function shuffle() {
    const drawn = shuffledTeams(players.length, format.teams, randomFraction);
    onChange(Object.fromEntries(players.map((p, i) => [p.id, drawn[i]])));
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
          Équipes
        </h3>
        <button
          type="button"
          onClick={shuffle}
          className="rounded-lg border border-indigo-500/40 px-3 py-1.5 text-sm font-medium text-indigo-600 transition hover:bg-indigo-500/10 dark:text-indigo-400"
        >
          🎲 Au hasard
        </button>
      </div>

      <div
        className="grid gap-2"
        style={{
          gridTemplateColumns: `repeat(${format.teams}, minmax(0, 1fr))`,
        }}
      >
        {numbers.map(n => (
          <fieldset
            key={n}
            aria-label={`Équipe ${n}`}
            className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-black/10 bg-black/[0.02] p-2 dark:border-white/10 dark:bg-white/[0.02]"
          >
            <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Équipe {n}
            </span>
            {players
              .filter(p => (teamOf[p.id] ?? 1) === n)
              .map(p => (
                <button
                  key={p.id}
                  type="button"
                  title="Changer d'équipe"
                  onClick={() =>
                    onChange({
                      ...teamOf,
                      [p.id]: nextTeam(teamOf[p.id] ?? 1, format.teams),
                    })
                  }
                  className="truncate rounded-lg border border-black/15 bg-white px-3 py-2 text-left text-sm font-medium transition hover:bg-black/5 dark:border-white/15 dark:bg-zinc-900 dark:hover:bg-white/5"
                >
                  {p.name}
                </button>
              ))}
          </fieldset>
        ))}
      </div>

      {valid ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Touche un joueur pour le changer d&apos;équipe.
          {formatHint(format)}
        </p>
      ) : (
        <p className="text-sm font-medium text-amber-600 dark:text-amber-500">
          {teamSizeRule(format)}
        </p>
      )}
    </section>
  );
}

/**
 * The mode choice and, in teams, the teams themselves — the one way both the
 * launch recap and the finished-game form ask for them. Renders nothing for a
 * game with no format at this table, and no choice for one only played in
 * teams. `onTouched` runs before any change, for
 * what the caller has to forget when the teams move (a winner already picked).
 */
export function TeamSetup({
  pick,
  players,
  onTouched,
}: Readonly<{
  pick: TeamPick;
  /** The table in seat order. */
  players: Player[];
  onTouched?: () => void;
}>) {
  if (pick.format === null) {
    return null;
  }

  return (
    <>
      {pick.format.teamsOnly ? null : (
        <ModeChoice
          mode={pick.mode}
          onChange={mode => {
            onTouched?.();
            pick.setMode(mode);
          }}
        />
      )}
      {pick.teamOf === null ? null : (
        <TeamsBlock
          format={pick.format}
          players={players}
          teamOf={pick.teamOf}
          onChange={next => {
            onTouched?.();
            pick.change(next);
          }}
        />
      )}
    </>
  );
}
