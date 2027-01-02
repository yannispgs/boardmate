import type { GameStatsRecord, PopulatedGame } from "@/lib/domain";
import { showsPartyScores } from "@/lib/game/party-scores";
import { GameStats } from "./GameStats";
import { PartyScoreTiles } from "./PartyScoreTiles";

/**
 * « La partie » of the finished screen: the table's scores, then what the party
 * left of its time and manches. A game that records neither (Papayoo) has the
 * scores alone.
 */
export function PartyPanel({
  game,
  records,
  rightGutter,
}: Readonly<{
  game: PopulatedGame;
  records: readonly GameStatsRecord[];
  /** Whether the pinned score handle needs the panel to stop short of it. */
  rightGutter: boolean;
}>) {
  return (
    // Applied here rather than inside the panel: what is pinned to the screen is
    // a fact the screen knows and the statistics do not, and the one wrapper
    // covers every variant the panel dispatches to.
    <div
      data-testid="party-panel"
      className={`flex flex-col gap-6 ${rightGutter ? "pe-10" : ""}`}
    >
      {showsPartyScores(game) ? (
        <PartyScoreTiles game={game} records={records} />
      ) : null}
      <GameStats game={game} />
    </div>
  );
}
