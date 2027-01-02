import type { PopulatedGame } from "@/lib/domain";
import { listedTeams } from "@/lib/game/team-mode";

/**
 * Who plays with whom, on the screen of a party that has nothing else to show
 * while it is played: no clock, no manche, no live score (Code Names). Nothing
 * once the party is `closing`: the end form lists the teams itself.
 */
export function PlayingTeams({
  game,
  closing,
}: Readonly<{ game: PopulatedGame; closing: boolean }>) {
  if (closing || !teamsFillScreen(game)) {
    return null;
  }

  const teams = listedTeams(
    game.players.map(p => ({
      name: p.player.name,
      team: p.team,
      score: null,
      isWinner: false,
    })),
  );

  return (
    <ul className="flex w-full max-w-xs flex-col gap-2">
      {teams.map(t => (
        <li
          key={t.team}
          className="flex flex-col rounded-xl border border-white/10 px-4 py-3"
        >
          <span className="text-xs text-zinc-400">Équipe {t.team}</span>
          <span className="font-medium text-zinc-100">{t.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** A party in teams with no clock and no manche: the teams fill its screen. */
function teamsFillScreen(game: PopulatedGame): boolean {
  return (
    game.mode === "teams" &&
    !game.boardgame.timed &&
    game.boardgame.stages === null
  );
}
