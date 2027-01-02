"use client";

import Link from "next/link";

import { ExtensionBadgeList } from "@/components/games/ExtensionBadgeList";
import { TrashIcon } from "@/components/icons";
import { Tooltip } from "@/components/Tooltip";
import type { GameListItem, PlayerId } from "@/lib/domain";
import type { GameProgress } from "@/lib/game/game-progress";
import { progressSummary } from "@/lib/game/game-progress";
import type { ScoreRecord } from "@/lib/game/score-records";
import { type ListedTeam, listedTeams } from "@/lib/game/team-mode";
import { formatNames } from "@/lib/game/tie-break";
import { RecordChip } from "./RecordChip";
import { StatusBadge } from "./StatusBadge";

/** Full start timestamp (date + HH:mm:ss), shown when hovering the date. */
function fullStart(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * The participant list, used as the player-count tooltip. A game that hands the
 * turn round the table numbers its seats and emphasises the player holding it,
 * so hovering the count says where the game is; the others are simply who sat
 * down, and a seat number there ranks people for nothing.
 */
function PlayOrder({
  players,
  currentPlayerId,
  numbered,
}: Readonly<{
  players: GameListItem["players"];
  currentPlayerId: PlayerId | null;
  numbered: boolean;
}>) {
  if (players.length === 0) {
    return <span>Aucun joueur</span>;
  }

  return (
    <ol className="flex flex-col gap-0.5">
      {players.map((p, i) => {
        const isCurrent = p.id === currentPlayerId;

        return (
          <li
            key={p.id}
            className={isCurrent ? "font-semibold text-white" : "text-zinc-300"}
          >
            {numbered ? `${i + 1}. ` : ""}
            {p.name}
            {isCurrent ? " ←" : ""}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The card's one-line status: how the finished game ended, that a new one is
 * still being set up, or whose turn it is in a running one. A running game with
 * nobody to name — the box hands no turn round the table — has nothing to say.
 */
function StatusLine({
  ended,
  preparing,
  stopped,
  outcome,
  progress,
  currentPlayerName,
}: Readonly<{
  ended: boolean;
  /** Not launched yet: nobody is up while the table sets the box up. */
  preparing: boolean;
  /** Stopped with « Terminer la partie »: the points are still to count. */
  stopped: boolean;
  outcome: string;
  progress: GameProgress;
  currentPlayerName: string | null;
}>) {
  if (ended) {
    return (
      <span className="mt-0.5 text-xs font-medium text-amber-600 dark:text-amber-500">
        {outcome === "" ? null : `${outcome} · `}
        {progressSummary(progress)}
      </span>
    );
  }

  if (stopped) {
    return (
      <span className="mt-0.5 text-xs font-medium text-amber-600 dark:text-amber-500">
        Scores à saisir
      </span>
    );
  }

  if (preparing) {
    return (
      <span className="mt-0.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
        En préparation
      </span>
    );
  }

  if (currentPlayerName === null) {
    return null;
  }

  return (
    <span className="mt-0.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
      Au tour de {currentPlayerName}
    </span>
  );
}

function InlinePlayOrder({
  players,
  currentPlayerId,
  numbered,
}: Readonly<{
  players: GameListItem["players"];
  currentPlayerId: PlayerId | null;
  numbered: boolean;
}>) {
  if (players.length === 0) {
    return null;
  }

  return (
    <ul className="mt-1.5 hidden flex-wrap gap-1 [@media(hover:none)]:flex">
      {players.map((p, i) => {
        const isCurrent = p.id === currentPlayerId;

        return (
          <li
            key={p.id}
            className={`rounded-full border px-2 py-0.5 text-[11px] ${
              isCurrent
                ? "border-indigo-400 font-semibold text-indigo-600 dark:text-indigo-400"
                : "border-black/10 text-zinc-500 dark:border-white/10"
            }`}
          >
            {numbered ? `${i + 1}. ` : ""}
            {p.name}
          </li>
        );
      })}
    </ul>
  );
}

/** « 🏆 Lulu + Yannou (167 pts) », or nothing when nobody is named. */
function trophy(names: string[], total: number | null): string {
  if (names.length === 0) {
    return "";
  }

  const points = total === null ? "" : ` (${total} pts)`;

  return `🏆 ${formatNames(names)}${points}`;
}

/**
 * How a finished game opens its line: the table's shared result on a
 * cooperative game; a party played in teams by its winning team(s), named by
 * their members, with the team's total (level teams share the win); a party
 * won by a camp nobody was in by the whole table losing; else the
 * winner(s) — several on an ex æquo no rule separated — and their score.
 */
function outcomeOf(
  game: GameListItem,
  coop: boolean,
  tableLost: boolean,
  teams: ListedTeam[] | null,
): string {
  if (coop) {
    return game.players.some(p => p.isWinner) ? "🎉 Victoire" : "😔 Défaite";
  }

  if (teams !== null) {
    const won = teams.filter(t => t.won);

    return trophy(
      won.map(t => t.label),
      won[0]?.total ?? null,
    );
  }

  if (tableLost) {
    return "😔 Toute la table perd";
  }

  const winners = game.players.filter(p => p.isWinner);

  return trophy(
    winners.map(w => w.name),
    winners[0]?.score ?? null,
  );
}

/**
 * One game in the list: the boardgame logo, name, start date and player count,
 * linking to the play screen. The date reveals the full timestamp on hover, and
 * the player count reveals the participants in play order. An **ongoing** game
 * surfaces how far along it is and whose turn it is; a **finished** game instead
 * shows the winner and how long it lasted (no "current" player). Both are
 * counted in the unit the box uses — laps for most, generations for Terraforming
 * Mars (see `gameProgress`). A party dealt inside an evening wears its rank
 * (« #2 ») next to the name, so a dozen identical Papayoo lines can be told
 * apart at a glance. On touch devices, where hover doesn't exist, the play
 * order is shown inline.
 *
 * Whose turn it is is only said of a game that actually hands the turn round
 * the table (`tracksTurns`): an untimed box seats a first player at launch and
 * never moves him, so the line would name the same person for the whole evening
 * whoever is holding the cards.
 *
 * The card reads its own `status`: an evening keeps its finished deals next to
 * the one still running, so a list no longer holds one status throughout.
 */
export function GameCard({
  game,
  boardgameName,
  logoUrl,
  progress,
  tracksTurns,
  coop = false,
  tableLost = false,
  record = null,
  partyRank = null,
  onAbandon,
}: Readonly<{
  game: GameListItem;
  boardgameName: string;
  logoUrl: string | null;
  /** How far along, in the boardgame's own unit — resolved by the list. */
  progress: GameProgress;
  /**
   * Whether the boardgame moves the turn from player to player — resolved by
   * the list, since it is a fact about the box, not the party.
   */
  tracksTurns: boolean;
  /** The game's record when this party still holds it — resolved by the list. */
  record?: ScoreRecord | null;
  /** Cooperative game: a finished one shows a shared victory/defeat, no winner. */
  coop?: boolean;
  /** Nobody won, in a game won by a camp: an outcome once it is finished. */
  tableLost?: boolean;
  /**
   * Which party of its evening this one is, when it belongs to one — resolved
   * by the list, since a sitting straddles the running and the finished cards.
   */
  partyRank?: number | null;
  /** When set (ongoing games only), shows an "abandon" (delete) button. */
  onAbandon?: () => void;
}>) {
  const ended = game.status === "ended";
  const count = game.players.length;
  const currentPlayer = game.players.find(p => p.id === game.currentPlayerId);
  const teams = game.mode === "teams" ? listedTeams(game.players) : null;
  const outcome = outcomeOf(game, coop, tableLost, teams);
  // A finished game has no "current" player to emphasise, and neither has a game
  // that never moved one.
  const current = ended || !tracksTurns ? null : game.currentPlayerId;

  return (
    <li className="flex items-stretch gap-2">
      <Link
        href={`/games/${game.id}/play`}
        className={`flex min-w-0 flex-1 items-center justify-between gap-3 rounded-xl border border-black/10 bg-white px-4 py-3 transition hover:border-indigo-400 dark:border-white/10 dark:bg-zinc-900 ${
          ended ? "opacity-60" : ""
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {logoUrl ? (
            // biome-ignore lint/performance/noImgElement: arbitrary Storage URLs, no next/image loader configured yet
            <img
              src={logoUrl}
              alt=""
              className="h-10 w-10 shrink-0 rounded-lg object-cover"
            />
          ) : (
            <span
              aria-hidden
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-black/5 text-lg dark:bg-white/5"
            >
              🎲
            </span>
          )}
          <div className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-medium">{boardgameName}</span>
              {partyRank === null ? null : (
                <span className="shrink-0 text-sm font-semibold text-zinc-400">
                  #{partyRank}
                </span>
              )}
              <RecordChip record={record} />
              {game.mode === "teams" ? (
                <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                  Équipes
                </span>
              ) : null}
            </span>
            <ExtensionBadgeList
              extensions={game.extensions}
              baseName={boardgameName}
            />
            {teams ? (
              <span className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                {teams.map(t => t.label).join(" · ")}
              </span>
            ) : null}
            <span className="mt-0.5 text-xs text-zinc-500">
              {ended ? null : (
                <>
                  {progress.label} {progress.count} ·{" "}
                </>
              )}
              <Tooltip label={fullStart(game.startedAt)}>
                {new Date(game.startedAt).toLocaleDateString("fr-FR")}
              </Tooltip>{" "}
              ·{" "}
              <Tooltip
                label={
                  <PlayOrder
                    players={game.players}
                    currentPlayerId={current}
                    numbered={tracksTurns}
                  />
                }
              >
                {count} {count > 1 ? "joueurs" : "joueur"}
              </Tooltip>
            </span>
            <StatusLine
              ended={ended}
              preparing={!ended && game.playStartedAt === null}
              stopped={game.status === "scoring"}
              outcome={outcome}
              progress={progress}
              currentPlayerName={
                current === null ? null : (currentPlayer?.name ?? null)
              }
            />
            <InlinePlayOrder
              players={game.players}
              currentPlayerId={current}
              numbered={tracksTurns}
            />
          </div>
        </div>
        <StatusBadge ended={ended} />
      </Link>
      {onAbandon ? (
        <button
          type="button"
          onClick={onAbandon}
          aria-label={`Abandonner la partie de ${boardgameName}`}
          title="Abandonner la partie"
          className="flex shrink-0 items-center rounded-xl border border-black/10 px-3 text-zinc-400 transition hover:border-red-400 hover:text-red-500 dark:border-white/10"
        >
          <TrashIcon />
        </button>
      ) : null}
    </li>
  );
}
