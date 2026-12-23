"use client";

import type { Player, PlayerId } from "@/lib/domain";
import { type TeamTotal, teamLabel } from "@/lib/game/team-mode";

/**
 * Which team took the game, picked by hand the way a classic party's winner is
 * — the best total is lit for the table once every score is in. Lighting both
 * teams records a tie: every member of the tied teams wins.
 */
export function TeamWinnerChoice({
  totals,
  players,
  winners,
  scored,
  onToggle,
}: Readonly<{
  totals: TeamTotal[];
  players: Player[];
  winners: PlayerId[];
  /** Whether the game counts points — an unscored one shows no totals. */
  scored: boolean;
  onToggle: (team: number) => void;
}>) {
  const nameOf = (id: PlayerId) => players.find(p => p.id === id)?.name ?? "";
  const won = totals.filter(
    t => t.members.length > 0 && t.members.every(id => winners.includes(id)),
  );

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3">
      <span className="text-sm font-semibold">Quelle équipe a gagné ?</span>

      <div
        role="group"
        aria-label="Équipe gagnante"
        className="flex flex-col gap-2"
      >
        {totals.map(t => {
          const pressed = won.includes(t);

          return (
            <button
              key={t.team}
              type="button"
              aria-pressed={pressed}
              onClick={() => onToggle(t.team)}
              className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-left text-sm font-medium transition ${
                pressed
                  ? "border-indigo-500 bg-indigo-600 text-white"
                  : "border-black/15 bg-white hover:bg-black/5 dark:border-white/15 dark:bg-zinc-900 dark:hover:bg-white/5"
              }`}
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-xs opacity-75">Équipe {t.team}</span>
                <span className="truncate">
                  {teamLabel(t.members.map(nameOf))}
                </span>
              </span>
              {scored ? <span>{t.total} pts</span> : null}
            </button>
          );
        })}
      </div>

      {won.length > 1 ? (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Égalité : tous les membres des équipes désignées gagnent.
        </p>
      ) : null}
    </div>
  );
}
