import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { GameId } from "@/lib/domain/ids";
import {
  boardgameStats,
  boardgameSummary,
  gameDetail,
  gameSummary,
  playerStats,
  playerSummary,
  resolveByName,
  ToolAnswerError,
} from "@/lib/mcp/read-models";
import type {
  BoardgameRepository,
  GameRepository,
  PlayerRepository,
} from "@/lib/repositories/types";

/**
 * The reads the connector is made of — and nothing else: no repository method
 * that writes is even reachable from here.
 */
export interface McpRepositories {
  games: Pick<GameRepository, "list" | "listStats" | "getPopulated">;
  players: Pick<PlayerRepository, "list">;
  boardgames: Pick<BoardgameRepository, "list">;
}

/** The context a tool call carries, reduced to what the tools read. */
export interface ToolContext {
  http?: { authInfo?: { token: string } };
}

interface ToolDefinition<Schema extends z.ZodObject> {
  title: string;
  description: string;
  inputSchema: Schema;
  run: (args: z.infer<Schema>, repos: McpRepositories) => Promise<unknown>;
}

function tool<Schema extends z.ZodObject>(definition: ToolDefinition<Schema>) {
  return definition;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const boardgameArg = z
  .string()
  .describe("Nom du jeu (même partiel, sans accents) ou son identifiant.");
const playerArg = z
  .string()
  .describe("Nom du joueur (même partiel, sans accents) ou son identifiant.");

export const TOOLS = {
  list_boardgames: tool({
    title: "Jeux",
    description:
      "Liste les jeux de société de Boardmate, avec le nombre de parties terminées de chacun.",
    inputSchema: z.object({}),
    async run(_args, repos) {
      const [boardgames, records] = await Promise.all([
        repos.boardgames.list(),
        repos.games.listStats(),
      ]);

      return boardgames.map(bg => boardgameSummary(bg, records));
    },
  }),

  list_players: tool({
    title: "Joueurs",
    description:
      "Liste les joueurs de Boardmate, avec leurs parties terminées et leurs victoires, " +
      "parties coopératives comprises : pour un taux de victoire, utiliser « player_stats ».",
    inputSchema: z.object({}),
    async run(_args, repos) {
      const [players, records] = await Promise.all([
        repos.players.list(),
        repos.games.listStats(),
      ]);

      return players.map(player => playerSummary(player, records));
    },
  }),

  list_games: tool({
    title: "Parties",
    description:
      "Liste les parties, les plus récentes d'abord : jeu, dates, joueurs, scores et vainqueurs. " +
      "« mode » vaut « teams » pour une partie par équipes, chaque joueur portant alors son « team ». " +
      "Filtrable par jeu et par joueur. Pour le détail d'une partie, utiliser get_game.",
    inputSchema: z.object({
      status: z
        .enum(["ended", "ongoing"])
        .default("ended")
        .describe("« ended » : terminées (défaut) ; « ongoing » : en cours."),
      boardgame: boardgameArg.optional(),
      player: playerArg.optional(),
      limit: z.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    }),
    async run({ status, boardgame, player, limit }, repos) {
      const [games, boardgames, players] = await Promise.all([
        repos.games.list({ status }),
        repos.boardgames.list(),
        player ? repos.players.list() : Promise.resolve([]),
      ]);
      const boardgameId = boardgame
        ? resolveByName(boardgames, boardgame, "jeu").id
        : null;
      const playerId = player
        ? resolveByName(players, player, "joueur").id
        : null;
      const names = new Map(boardgames.map(bg => [bg.id, bg.name]));

      return games
        .filter(g => !boardgameId || g.boardgameId === boardgameId)
        .filter(g => !playerId || g.players.some(p => p.id === playerId))
        .slice(0, limit)
        .map(g => gameSummary(g, names));
    },
  }),

  get_game: tool({
    title: "Détail d'une partie",
    description:
      "Le détail d'une partie : joueurs dans l'ordre de jeu, scores et leur décomposition, " +
      "vainqueurs, nombre de tours et temps de jeu de chacun.",
    inputSchema: z.object({
      id: z
        .string()
        .describe("Identifiant de la partie (donné par list_games)."),
    }),
    async run({ id }, repos) {
      const game = await repos.games.getPopulated(id as GameId);

      if (!game) {
        throw new ToolAnswerError(
          `Aucune partie ne porte l'identifiant « ${id} ».`,
        );
      }

      return gameDetail(game);
    },
  }),

  player_stats: tool({
    title: "Stats d'un joueur",
    description:
      "Le bilan d'un joueur sur les parties terminées : victoires, taux de victoire, " +
      "et jeu par jeu meilleur score, score moyen, temps moyen par tour. " +
      "Les parties par équipes n'y entrent pas ; les parties coopératives y sont " +
      "comptées, sauf dans le taux de victoire.",
    inputSchema: z.object({ player: playerArg }),
    async run({ player }, repos) {
      const [players, records, boardgames] = await Promise.all([
        repos.players.list(),
        repos.games.listStats(),
        repos.boardgames.list(),
      ]);

      return playerStats(
        resolveByName(players, player, "joueur"),
        records,
        boardgames,
      );
    },
  }),

  boardgame_stats: tool({
    title: "Stats d'un jeu",
    description:
      "Le bilan d'un jeu sur ses parties terminées : durée moyenne, score gagnant moyen, " +
      "meilleurs scores, et victoires de chaque joueur. Les parties par équipes n'y entrent pas.",
    inputSchema: z.object({ boardgame: boardgameArg }),
    async run({ boardgame }, repos) {
      const [boardgames, records] = await Promise.all([
        repos.boardgames.list(),
        repos.games.listStats(),
      ]);

      return boardgameStats(
        resolveByName(boardgames, boardgame, "jeu"),
        records,
      );
    },
  }),
};

/** A tool's failure, as the model reads it. */
function toolError(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

/**
 * Registers every tool on `server`. `reposFor` builds the repositories for the
 * call, from the account's token: each call reads as that account, under the
 * RLS policies, and nothing is shared between calls.
 *
 * A failed read is answered as a tool error the model can read (« aucun joueur
 * ne correspond… »), not as a protocol failure. Only a {@link ToolAnswerError}
 * is passed on word for word: anything else — a database error, a bug — would
 * hand the client technical details, so it is logged here and answered with a
 * generic sentence.
 */
export function registerTools(
  server: McpServer,
  reposFor: (ctx: ToolContext) => McpRepositories,
): void {
  for (const [name, definition] of Object.entries(TOOLS)) {
    const { title, description, inputSchema, run } =
      definition as ToolDefinition<z.ZodObject>;

    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (args: unknown, ctx: ToolContext) => {
        try {
          const result = await run(args as never, reposFor(ctx));

          return { content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch (error) {
          if (error instanceof ToolAnswerError) {
            return toolError(error.message);
          }

          console.error(`mcp: tool ${name} failed`, error);

          return toolError("Lecture impossible.");
        }
      },
    );
  }
}
