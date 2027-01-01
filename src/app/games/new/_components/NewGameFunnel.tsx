"use client";

import { useRouter } from "next/navigation";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";
import { DraftNotice } from "@/components/DraftNotice";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import type {
  Boardgame,
  Config,
  ConfigValues,
  ExtensionId,
  ExtensionScenarioId,
  GameStage,
  PlayerId,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { initialScoreFor } from "@/lib/game/scoring";
import { tracksPlayerTurns } from "@/lib/game/turn-time";
import { useBoardgames } from "@/lib/hooks/use-boardgames";
import { useConfigs } from "@/lib/hooks/use-configs";
import { useFields } from "@/lib/hooks/use-fields";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { useGames } from "@/lib/hooks/use-games";
import { useLatch } from "@/lib/hooks/use-latch";
import { usePlayers } from "@/lib/hooks/use-players";
import {
  alsoLost,
  BLANK_NEW_PARTY,
  BLANK_SETUP,
  fitNewParty,
  newPartyFields,
} from "@/lib/ui/party-draft";
import { PlayerCountNote } from "../../_components/PlayerCountNote";
import { PlayerPickCardList } from "../../_components/PlayerPickCardList";
import { tileClass } from "../../_components/tile-class";
import { usePlayerPick } from "../../_components/use-player-pick";
import { FunnelStep } from "./FunnelStep";
import { RecapStep } from "./RecapStep";

export function NewGameFunnel() {
  const router = useRouter();
  const { boardgames, loading, error: loadError, reload } = useBoardgames();
  const playerList = usePlayers();
  const { players } = playerList;
  const { createGame } = useGames();

  // Everything chosen along the way, in one value: what the draft keeps.
  const [party, setParty, setWhole] = useFields(() => BLANK_NEW_PARTY);
  // What a resumed draft named that is no longer there to be chosen.
  const [gone, setGone] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The draft names a game and players: it is read once both are, against the
  // blank funnel, and nothing is offered to choose before.
  const opened = useLatch(
    !loading &&
      loadError === null &&
      !playerList.loading &&
      playerList.error === null,
  );
  const fields = useMemo(
    () => newPartyFields(boardgames.map(b => b.id)),
    [boardgames],
  );
  const formDraft = useFormDraft({
    form: opened ? "new-game" : null,
    fields,
    value: party,
    onResume: resumed => {
      const fitted = fitNewParty(
        resumed,
        players.filter(p => p.isActive).map(p => p.id),
        boardgames.find(b => b.id === resumed.boardgameId),
      );

      setGone(fitted.lost);
      setWhole(fitted.value);
    },
  });

  const boardgame = boardgames.find(b => b.id === party.boardgameId) ?? null;
  const seated = party.playerIds.flatMap(id =>
    players.filter(p => p.id === id),
  );

  async function launch(
    configValues: ConfigValues | null,
    extensionIds: ExtensionId[],
    scenarioByExtension: Record<ExtensionId, ExtensionScenarioId>,
    stages: GameStage[],
    teams: number[] | undefined,
  ) {
    if (!boardgame) {
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const game = await createGame({
        boardgameId: boardgame.id,
        configId: party.configId,
        configValues,
        playerIds: seated.map(p => p.id),
        // Given only in a game in teams: its presence is what makes one.
        ...(teams === undefined ? {} : { teams }),
        initialScore: initialScoreFor(boardgame.scoring),
        extensionIds,
        scenarioByExtension,
        stages,
      });
      formDraft.forget();
      router.push(`/games/${game.id}/play`);
    } catch (cause) {
      reportError(cause, "game-create");
      setError("Création de la partie impossible.");
      setCreating(false);
    }
  }

  /** The screen of the step the funnel is at. */
  function screen() {
    if (party.step === 2 && boardgame) {
      return (
        <ConfigStep
          boardgameId={boardgame.id}
          onBack={() => setWhole(BLANK_NEW_PARTY)}
          onPick={cfg => {
            setWhole(current => ({
              ...current,
              configId: cfg?.id ?? null,
              step: 3,
            }));
          }}
        />
      );
    }

    if (party.step === 3 && boardgame) {
      return (
        <PlayersStep
          minPlayers={boardgame.minPlayers}
          maxPlayers={boardgame.maxPlayers}
          ordered={tracksPlayerTurns(boardgame)}
          selected={party.playerIds}
          onSelected={next => setParty("playerIds", next)}
          onBack={() => setParty("step", 2)}
          onConfirm={playerIds => {
            setWhole(current => ({ ...current, playerIds, step: 4 }));
          }}
        />
      );
    }

    if (party.step === 4 && boardgame) {
      return (
        <RecapStep
          boardgame={boardgame}
          configId={party.configId}
          players={seated}
          setup={party}
          creating={creating}
          error={error}
          onSetup={setParty}
          // The recap is read afresh each time it is come to.
          onBack={() => {
            setWhole(current => ({ ...current, ...BLANK_SETUP, step: 3 }));
          }}
          onConfigGone={() => {
            setGone(labels => [...labels, fields.configId.label]);
            setWhole(current => ({ ...current, configId: null, step: 2 }));
          }}
          onLost={lost => setGone(labels => [...labels, ...lost])}
          onReorderPlayers={reordered => {
            setParty(
              "playerIds",
              reordered.map(p => p.id),
            );
          }}
          onLaunch={launch}
        />
      );
    }

    return (
      <FunnelStep title="1 · Choisis un jeu">
        <LoadError
          message={loadError ?? playerList.error}
          onRetry={() => Promise.all([reload(), playerList.reload()])}
        />
        <ListState
          loading={!opened && (loadError ?? playerList.error) === null}
          empty={opened && boardgames.length === 0}
          emptyLabel={<>Aucun jeu. Ajoute-en un dans « Jeux » d&apos;abord.</>}
        >
          <ul className="flex flex-col gap-2">
            {(opened ? boardgames : []).map(b => (
              <li key={b.id}>
                <button
                  type="button"
                  className={`${tileClass} w-full`}
                  onClick={() => {
                    setWhole({
                      ...BLANK_NEW_PARTY,
                      boardgameId: b.id,
                      step: 2,
                    });
                  }}
                >
                  {b.name}
                </button>
              </li>
            ))}
          </ul>
        </ListState>
      </FunnelStep>
    );
  }

  return (
    <>
      <div className="shrink-0 pb-4 empty:hidden">
        <DraftNotice draft={alsoLost(formDraft, gone)} />
      </div>

      {screen()}
    </>
  );
}

function ConfigStep({
  boardgameId,
  onPick,
  onBack,
}: Readonly<{
  boardgameId: Boardgame["id"];
  onPick: (config: Config | null) => void;
  onBack: () => void;
}>) {
  const { configs, loading } = useConfigs(boardgameId);

  return (
    <FunnelStep title="2 · Choisis une configuration" onBack={onBack}>
      <ul className="flex flex-col gap-2">
        <li>
          <button
            type="button"
            className={`${tileClass} w-full`}
            onClick={() => onPick(null)}
          >
            Sans configuration
          </button>
        </li>
        {loading ? (
          <li className="text-sm text-zinc-500">Chargement…</li>
        ) : (
          configs.map(c => (
            <li key={c.id}>
              <button
                type="button"
                className={`${tileClass} w-full`}
                onClick={() => onPick(c)}
              >
                {c.name}
              </button>
            </li>
          ))
        )}
      </ul>
    </FunnelStep>
  );
}

function PlayersStep({
  minPlayers,
  maxPlayers,
  ordered,
  selected,
  onSelected,
  onConfirm,
  onBack,
}: Readonly<{
  minPlayers: number | null;
  maxPlayers: number | null;
  /**
   * Whether the game hands the turn from one player to the next. When it does
   * not, picking is just a checkmark: the click order still seats the players
   * — it orders the score sheet — but it ranks nobody, and numbering it would
   * promise a turn order the game never plays.
   */
  ordered: boolean;
  /** The picked players' ids, in seat order: the funnel's own state. */
  selected: PlayerId[];
  onSelected: Dispatch<SetStateAction<PlayerId[]>>;
  onConfirm: (playerIds: PlayerId[]) => void;
  onBack: () => void;
}>) {
  const pick = usePlayerPick({
    selection: [selected, onSelected],
    minPlayers,
    maxPlayers,
  });

  return (
    <FunnelStep
      title={
        ordered
          ? "3 · Choisis les joueurs (dans l’ordre de jeu)"
          : "3 · Choisis les joueurs"
      }
      onBack={onBack}
      footer={
        <>
          <PlayerCountNote
            count={pick.selected.length}
            minPlayers={minPlayers}
            maxPlayers={maxPlayers}
            tooMany={pick.tooMany}
          />

          <button
            type="button"
            disabled={!pick.canContinue}
            onClick={() => onConfirm(pick.picked.map(p => p.id))}
            className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
          >
            Continuer →
          </button>
        </>
      }
    >
      <ListState
        loading={pick.loading}
        empty={pick.active.length === 0}
        emptyLabel="Aucun joueur actif. Ajoute-en dans « Joueurs »."
      >
        <PlayerPickCardList
          players={pick.listed}
          selected={pick.selected}
          ordered={ordered}
          onToggle={pick.toggle}
          onReorder={pick.reorder}
        />
      </ListState>
    </FunnelStep>
  );
}
