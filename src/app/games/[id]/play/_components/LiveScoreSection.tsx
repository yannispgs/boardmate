"use client";

import type { PopulatedGame } from "@/lib/domain";
import { liveProposal } from "@/lib/game/party-outcome";
import { stopsAtRoundEnd } from "@/lib/game/stop-condition";
import { teamLabel } from "@/lib/game/team-mode";
import { LiveEndPrompt } from "./LiveEndPrompt";
import { namedPlayers } from "./named-players";
import { ScorePanel } from "./ScorePanel";
import type { EndFlowState } from "./use-end-flow";
import type { LiveScores } from "./use-live-scores";

/**
 * Live scoring: the running totals the table keeps up to date as it plays, and
 * the prompt that offers to end the game as soon as one of them reaches the
 * score it is won on. Games scored at the end get neither.
 */
export function LiveScoreSection({
  game,
  live,
  flow,
  preparing,
  disabled,
}: Readonly<{
  game: PopulatedGame;
  live: LiveScores;
  flow: EndFlowState;
  /** Nothing is scored before the game is launched. */
  preparing: boolean;
  disabled: boolean;
}>) {
  const scoring = game.boardgame.scoring;

  if (preparing || scoring?.timing !== "live") {
    return null;
  }

  // Who the target-reached prompt proposes as winner, already resolved through
  // the game's own rules — or, played in teams, the best team on the live
  // totals, whole.
  const proposal = liveProposal(
    { mode: game.mode, seats: game.players },
    live.scores,
    scoring.tieBreak ?? [],
    game.currentPlayerId,
  );
  const named = namedPlayers(game);
  const team = proposal.team;
  const teams = team?.teams
    .map(t => ({
      team: t.team,
      label: teamLabel(
        t.members.map(id => named.find(p => p.id === id)?.name ?? ""),
      ),
      total: t.total,
      won: t.members.some(id => team.winners.includes(id)),
    }))
    .sort((a, b) => a.team - b.team);

  return (
    <>
      <ScorePanel
        players={game.players}
        scores={live.scores}
        threshold={game.winThreshold}
        allowNegative={scoring.allowNegative ?? false}
        minScore={scoring.minScore ?? 0}
        onSet={live.setScore}
        disabled={disabled}
        open={live.panelOpen}
        onOpenChange={live.setPanelOpen}
      />

      {live.promptOpen ? (
        <LiveEndPrompt
          players={namedPlayers(game)}
          scores={live.scores}
          note={
            stopsAtRoundEnd(scoring)
              ? "L'objectif est atteint et le tour de table est terminé. Confirme le gagnant."
              : "L'objectif est atteint. Confirme le gagnant."
          }
          defaultWinnerIds={proposal.winners}
          tieBreak={proposal.shownTieBreak}
          teams={teams}
          onEnd={winnerIds => {
            live.setPromptOpen(false);
            // Persist every player's live score, not just the winner's, so no
            // one is left unscored in the finished game.
            flow.endWithLiveScores(
              winnerIds,
              game.players.map(p => ({
                playerId: p.playerId,
                score: live.scores[p.playerId] ?? 0,
              })),
              proposal.tieBreak,
            );
          }}
          onCancel={() => live.setPromptOpen(false)}
          disabled={disabled}
        />
      ) : null}
    </>
  );
}
