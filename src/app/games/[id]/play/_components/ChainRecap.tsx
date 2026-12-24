"use client";

import { SummaryList, SummaryRow } from "@/components/SummaryList";
import type { FieldSpec, Player, PopulatedGame } from "@/lib/domain";
import { configRecap } from "@/lib/game/config-recap";
import { teamLabel } from "@/lib/game/team-mode";
import { tracksPlayerTurns } from "@/lib/game/turn-time";
import { FirstPlayerDraw } from "../../../_components/FirstPlayerDraw";

/**
 * Everything the next deal inherits from the one that just ended, laid out to be
 * read inside the confirmation that deals it.
 *
 * ⚠️ This list has one job: to be **true to {@link chainedGame}**. Every row is
 * something that module actually carries over — the game, the configuration and
 * its attributes, the players in their seats, the active extensions, the
 * evening. Nothing is listed because it would be reassuring to see, and anything
 * that stops being carried has to stop being printed here in the same commit.
 *
 * The seats are the reason a recap earns its place at all: chaining asks nothing,
 * so the one thing a table cannot check by looking at the screen it is on is
 * what the *next* party will be set up with — and the players are the one part
 * of that it may change from here, when somebody arrives or goes home.
 */
export function ChainRecap({
  game,
  fields,
  loading,
  seated,
  teams,
  onEditPlayers,
  onDrawFirstPlayer,
}: Readonly<{
  game: PopulatedGame;
  fields: readonly FieldSpec[];
  /**
   * Whether the attributes are still being fetched. Said out loud rather than
   * rendered as an empty list: « no attributes » and « not known yet » look the
   * same on screen and mean opposite things, and this recap is read to be
   * trusted.
   */
  loading: boolean;
  /** The next party's players, first seat first. */
  seated: readonly Player[];
  /** Each seat's team, same index as `seated`, when the teams carry over. */
  teams: readonly number[] | undefined;
  onEditPlayers: () => void;
  onDrawFirstPlayer: () => void;
}>) {
  const ordered = tracksPlayerTurns(game.boardgame);
  const names = ordered
    ? seated.map((p, i) => {
        return `${i + 1}. ${p.name}`;
      })
    : seated.map(p => {
        return p.name;
      });
  const attributes = configRecap(fields, game.configValues);
  // Whether anybody came or went: the teams can also drop with the same table,
  // when the game no longer has a format for it — the reason must not lie.
  const playing = new Set(game.players.map(p => p.playerId));
  const tableChanged =
    seated.length !== playing.size || seated.some(p => !playing.has(p.id));

  return (
    <div className="flex flex-col gap-3 text-left">
      <SummaryList>
        <SummaryRow label="Jeu">{game.boardgame.name}</SummaryRow>
        <SummaryRow label="Configuration">
          {game.config ? game.config.name : "Configuration par défaut"}
        </SummaryRow>
        <SummaryRow label={ordered ? "Joueurs et ordre" : "Joueurs"}>
          {names.join(ordered ? " · " : ", ")}
        </SummaryRow>

        {/* A party in teams whose teams no longer fit the table is dealt
            classic: said here, or the table finds out once it plays. */}
        {game.mode === "teams" && teams === undefined ? (
          <SummaryRow label="Mode">
            {tableChanged
              ? "Classique : la tablée a changé, les équipes ne suivent pas"
              : "Classique : les équipes ne suivent pas"}
          </SummaryRow>
        ) : null}

        {teams === undefined ? null : (
          <SummaryRow label="Équipes">
            {[...new Set(teams)]
              .sort((x, y) => x - y)
              .map(
                team =>
                  `Équipe ${team} : ${teamLabel(
                    seated.filter((_, i) => teams[i] === team).map(p => p.name),
                  )}`,
              )
              .join(" · ")}
          </SummaryRow>
        )}

        {game.extensions.length > 0 ? (
          <SummaryRow label="Extensions">
            {game.extensions
              .map(e => {
                return e.name;
              })
              .join(", ")}
          </SummaryRow>
        ) : null}

        <SummaryRow label="Soirée">
          La même, la partie s&apos;y ajoute
        </SummaryRow>
      </SummaryList>

      <button
        type="button"
        onClick={onEditPlayers}
        className="self-start rounded-lg border border-indigo-500/40 px-3 py-1.5 text-sm font-medium text-indigo-600 transition hover:bg-indigo-500/10 dark:text-indigo-400"
      >
        👥 Modifier les joueurs
      </button>

      {ordered && seated.length >= 2 ? (
        <FirstPlayerDraw name={seated[0]?.name} onDraw={onDrawFirstPlayer} />
      ) : null}

      {loading ? (
        <SummaryList>
          <SummaryRow label="Attributs">Chargement…</SummaryRow>
        </SummaryList>
      ) : null}

      {!loading && attributes.length > 0 ? (
        <SummaryList>
          {attributes.map(line => {
            return (
              <SummaryRow key={line.key} label={line.label}>
                {line.value}
              </SummaryRow>
            );
          })}
        </SummaryList>
      ) : null}
    </div>
  );
}
