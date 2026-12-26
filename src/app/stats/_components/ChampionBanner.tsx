import type { GlobalStats } from "@/lib/game/global-stats";

/** The player with the most wins on this game, when there is one. */
export function ChampionBanner({
  champion,
}: Readonly<{ champion: GlobalStats["players"][number] | null }>) {
  if (!champion || champion.wins === 0) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 text-sm">
      <span aria-hidden>🏆</span>
      <span>
        <span className="font-semibold">{champion.name}</span> domine ce jeu —{" "}
        {champion.wins} victoire{champion.wins > 1 ? "s" : ""} sur{" "}
        {champion.games}
      </span>
    </div>
  );
}
