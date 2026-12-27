import type { PlayerId } from "@/lib/domain";
import type { GlobalStats } from "@/lib/game/global-stats";
import type { PositionIndex } from "@/lib/game/position-index";
import type { TallyExitStat } from "@/lib/game/tally-averages";
import { GamePlayerTable } from "./GamePlayerTable";
import { StatsSection } from "./StatsSection";
import { TimeIndexInfo } from "./TimeIndexInfo";

/** Every player's figures on the game in view. */
export function GamePlayersSection({
  players,
  scored,
  timed,
  exits,
  positions,
}: Readonly<{
  players: GlobalStats["players"];
  scored: boolean;
  /** Whether this game attributes the time it records to a single player. */
  timed: boolean;
  /** Who goes out first, on a game counted manche by manche; null elsewhere. */
  exits: TallyExitStat[] | null;
  /** Where each player tends to finish; null where the game ranks nobody. */
  positions: ReadonlyMap<PlayerId, PositionIndex> | null;
}>) {
  return (
    <StatsSection
      title={
        <>
          Statistiques des joueurs sur ce jeu
          {timed ? <TimeIndexInfo /> : null}
        </>
      }
    >
      <GamePlayerTable
        players={players}
        scored={scored}
        timed={timed}
        exits={exits}
        positions={positions}
      />
    </StatsSection>
  );
}
