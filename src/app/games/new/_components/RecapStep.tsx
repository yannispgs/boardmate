"use client";

import { type ReactNode, useEffect, useState } from "react";
import { ConfigField } from "@/components/ConfigField";
import { HiddenMaterial } from "@/components/catan/HiddenMaterial";
import { ErrorText } from "@/components/ErrorText";
import { useConfirm } from "@/components/use-confirm";
import { hiddenMaterial } from "@/lib/catan/hidden-material";
import { buildDefaults, validateConfigValues } from "@/lib/config/validation";
import type {
  Boardgame,
  ConfigId,
  ConfigTemplate,
  ConfigValues,
  Extension,
  ExtensionId,
  ExtensionScenarioId,
  FieldSpec,
  GameStage,
  Player,
  RoundGoal,
  StageSpec,
} from "@/lib/domain";
import { composeConfigFields, composeGoals } from "@/lib/game/extensions";
import { DEFAULT_STAGE_LABEL } from "@/lib/game/finished-setup";
import { type FunnelBoard, funnelBoard } from "@/lib/game/funnel-board";
import { type StagePick, stageCalendar } from "@/lib/game/stage";
import { formatFor } from "@/lib/game/team-mode";
import { tracksPlayerTurns } from "@/lib/game/turn-time";
import { type WinTargetView, winTargetView } from "@/lib/game/win-target";
import { useConfigs } from "@/lib/hooks/use-configs";
import { useReadExtensions } from "@/lib/hooks/use-extensions";
import type { FieldSetter } from "@/lib/hooks/use-fields";
import type { NewParty } from "@/lib/ui/party-draft";
import { toggled } from "@/lib/ui/selection";
import { ExtensionPicker } from "../../_components/ExtensionPicker";
import { FirstPlayerWheel } from "../../_components/FirstPlayerWheel";
import { TeamSetup } from "../../_components/TeamsBlock";
import { useDropRetired } from "../../_components/use-drop-retired";
import { useTeams } from "../../_components/use-teams";
import { BoardStep } from "./BoardStep";
import { FunnelStep } from "./FunnelStep";
import { RecapSummary } from "./RecapSummary";
import { StageGoalsStep } from "./StageGoalsStep";
import { WinTargetBar } from "./WinTargetBar";

/** The fog's preparation list, framed to sit inside the launch confirmation. */
const fogDetailsClass =
  "flex flex-col gap-3 rounded-lg border border-black/10 p-3 text-left dark:border-white/10";

/**
 * The funnel's last step: everything the game is about to start with, laid out
 * one more time — players, extensions, tunable attributes and the score to
 * reach — then the launch itself. Games played on a board get one extra step
 * (drawing it) between the recap checking out and the confirmation.
 */
export function RecapStep({
  boardgame,
  configId,
  players,
  setup,
  creating,
  error,
  onSetup,
  onBack,
  onConfigGone,
  onLost,
  onReorderPlayers,
  onLaunch,
}: Readonly<{
  boardgame: Boardgame;
  configId: ConfigId | null;
  players: Player[];
  /** What is chosen on the recap: the funnel's state, which the draft keeps. */
  setup: NewParty;
  creating: boolean;
  error: string | null;
  onSetup: FieldSetter<NewParty>;
  onBack: () => void;
  /** The chosen configuration no longer exists (a resumed funnel). */
  onConfigGone: () => void;
  /** Labels of what else of a resumed funnel is no longer offered. */
  onLost: (labels: string[]) => void;
  onReorderPlayers: (players: Player[]) => void;
  onLaunch: (
    values: ConfigValues | null,
    extensionIds: ExtensionId[],
    scenarioByExtension: Record<ExtensionId, ExtensionScenarioId>,
    stages: GameStage[],
    /** Each seat's team, same index as `players` — only in a game in teams. */
    teams: number[] | undefined,
  ) => void;
}>) {
  const {
    template,
    configs,
    loading,
    error: configsError,
  } = useConfigs(boardgame.id);
  const config = configs.find(c => c.id === configId) ?? null;
  const configGone =
    configId !== null && !loading && configsError === null && config === null;
  // Played in teams only when the game has a format for this many players.
  const teamFormat = formatFor(boardgame.teamFormats, players.length);
  const teamPick = useTeams(
    boardgame.id,
    teamFormat,
    players,
    onReorderPlayers,
    [setup.teams, teams => onSetup("teams", teams)],
  );
  const offered = useReadExtensions(boardgame.id);
  const extensions = offered ?? [];
  const { requestConfirm, confirmDialog } = useConfirm();
  const [invalid, setInvalid] = useState<string | null>(null);
  const [wheelOpen, setWheelOpen] = useState(false);
  // Set once the recap checks out, holding the values it validated: from there
  // the launch is one board away, and going back gives the recap as it was.
  const [ready, setReady] = useState<{ values: ConfigValues | null } | null>(
    null,
  );
  // Which of the post-recap steps is on screen, once the recap checks out.
  const [extraStep, setExtraStep] = useState(0);
  const {
    // The goal tiles laid on the board, one per manche (Wingspan).
    picks,
    // Selected extensions and, per scenario-based one, the chosen scenario.
    extensionIds: selectedExt,
    scenarioByExtension: scenarioByExt,
  } = setup;

  useDropRetired(offered, setup, kept => {
    onSetup("extensionIds", kept.extensionIds);
    onSetup("scenarioByExtension", kept.scenarioByExtension);
    onLost(kept.lost);
  });

  useEffect(() => {
    if (configGone) {
      onConfigGone();
    }
  }, [configGone, onConfigGone]);

  const active = extensions.filter(e => selectedExt.includes(e.id));
  // Config fields composed with the active extensions (fields merged by key).
  const composedFields = composeConfigFields(template?.fields ?? [], active);

  // The board this game will be set up on, once it is settled enough to draw
  // one — null for a game the app has no board to offer, which launches from
  // the recap as it always did.
  const board = funnelBoard(boardgame, active, scenarioByExt, players.length);

  // Games played on a calendar (Wingspan) have their goal tiles drawn at setup:
  // the length of every manche depends on them, so they are asked for before
  // anybody sits down — and after the recap, since an extension brings its own.
  const stageSpec = boardgame.stages;
  const schedule = baseSchedule(stageSpec);
  const goalTiles = composeGoals(boardgame.roundGoals, active);
  const needsGoals = schedule.length > 0 && goalTiles.length > 0;
  const calendar = needsGoals ? stageCalendar(schedule, picks, goalTiles) : [];

  // What still stands between a checked-out recap and the first turn, in order.
  const afterRecap = postRecapSteps(board !== null, needsGoals);

  // The selected config over the (composed) template defaults, then what was
  // typed for this game only: every attribute shows a value tweakable here. Read
  // at each render rather than seeded into a state — the template comes back as a
  // NEW object on every realtime change to its table, and seeding on that wrote
  // the defaults back over what the table had just typed (a win target of 5
  // turned into 10 again under its fingers).
  const values: ConfigValues | null =
    template === null
      ? null
      : {
          ...buildDefaults(composedFields),
          ...config?.values,
          ...setup.edits,
        };

  const target = winTargetView(
    boardgame.scoring?.stopCondition ?? null,
    composedFields,
    values,
    active,
    scenarioByExt,
  );
  const editableFields = composedFields.filter(f => f.key !== target.field);

  function setField(key: string, value: unknown) {
    onSetup("edits", edits => ({ ...edits, [key]: value }));
  }

  function confirmLaunch(snapshot: ConfigValues | null) {
    const fogZones = fogPile(board);

    requestConfirm({
      message: "Tout est prêt ? La partie va être créée.",
      confirmLabel: "Créer",
      details:
        fogZones.length > 0 ? (
          <HiddenMaterial zones={fogZones} className={fogDetailsClass} />
        ) : undefined,
      onConfirm: () =>
        onLaunch(
          snapshot,
          selectedExt,
          scenarioByExt,
          calendar,
          teamPick.teams,
        ),
    });
  }

  function handleLaunch() {
    if (!teamPick.valid) {
      return;
    }

    const check = checkLaunch(
      active,
      scenarioByExt,
      template ?? null,
      composedFields,
      values,
    );

    if (!check.ok) {
      setInvalid(check.reason);

      return;
    }

    setInvalid(null);
    setReady({ values: check.values });
    setExtraStep(0);

    // A recap with nothing left to settle leads straight to the confirmation.
    if (afterRecap.length === 0) {
      confirmLaunch(check.values);
    }
  }

  /** Leaves a post-recap step: on to the next one, or to the launch itself. */
  function stepOn(values: ConfigValues | null) {
    const next = extraStep + 1;

    if (next >= afterRecap.length) {
      confirmLaunch(values);

      return;
    }

    setExtraStep(next);
  }

  /** Backs out of a post-recap step: to the previous one, or to the recap. */
  function stepBack() {
    if (extraStep === 0) {
      setReady(null);

      return;
    }

    setExtraStep(extraStep - 1);
  }

  const onScreen = ready === null ? null : (afterRecap[extraStep] ?? null);

  if (ready !== null && onScreen !== null) {
    return (
      <>
        <PostRecapStep
          step={onScreen}
          board={board}
          stages={stageSpec}
          schedule={schedule}
          catalogue={goalTiles}
          picks={picks}
          creating={creating}
          error={error}
          onPicks={next => onSetup("picks", next)}
          onBack={stepBack}
          onValidate={() => stepOn(ready.values)}
        />
        {confirmDialog}
      </>
    );
  }

  return (
    <FunnelStep
      title={
        afterRecap.length === 0
          ? "4 · Vérifie et lance la partie"
          : "4 · Vérifie la partie"
      }
      onBack={onBack}
      footer={
        <RecapFooter
          loading={loading}
          target={target}
          invalid={invalid}
          error={error}
          creating={creating}
          blocked={
            !teamPick.valid ||
            // Resumed extensions, before they are read.
            (selectedExt.length > 0 && offered === null)
          }
          // A board to draw or tiles to lay means one more step before the game
          // actually starts.
          launchLabel={recapActionLabel(afterRecap[0] ?? null)}
          onChangeTarget={value => {
            if (target.field !== null) {
              setField(target.field, value);
            }
          }}
          onLaunch={handleLaunch}
        />
      }
    >
      {loading ? (
        <p className="text-sm text-zinc-500">Chargement…</p>
      ) : (
        <>
          <RecapSummary
            boardgameName={boardgame.name}
            config={config}
            players={players}
            // A game that never hands the turn round has no order to show and
            // no first player to draw — the launch seats one and never moves
            // off him.
            ordered={tracksPlayerTurns(boardgame)}
            onDrawFirstPlayer={() => setWheelOpen(true)}
          />

          <TeamSetup pick={teamPick} players={players} />

          {extensions.length > 0 ? (
            <ExtensionPicker
              extensions={extensions}
              selected={selectedExt}
              scenarioByExtension={scenarioByExt}
              players={players.length}
              onToggle={id => {
                onSetup("extensionIds", prev => toggled(prev, id));
                // Their fields' defaults may differ (a raised win target):
                // what was typed over the old ones no longer stands.
                onSetup("edits", {});
              }}
              onPickScenario={(extension, id) => {
                onSetup("scenarioByExtension", prev => ({
                  ...prev,
                  [extension]: id,
                }));
              }}
            />
          ) : null}

          {editableFields.length > 0 ? (
            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
                Attributs de la partie
              </h3>
              {editableFields.map(field => (
                <ConfigField
                  key={field.key}
                  field={field}
                  value={values?.[field.key]}
                  onChange={v => setField(field.key, v)}
                />
              ))}
            </div>
          ) : null}

          {confirmDialog}
          {wheelOpen ? (
            <FirstPlayerWheel
              players={players}
              onResult={ordered => {
                // Teammates kept apart: an order that would seat them side by
                // side is never taken (the wheel only turns the table round).
                if (teamPick.allows(ordered)) {
                  onReorderPlayers(ordered);
                }
                setWheelOpen(false);
              }}
              onClose={() => setWheelOpen(false)}
            />
          ) : null}
        </>
      )}
    </FunnelStep>
  );
}

/**
 * Whether the recap can launch, and what with. The values are carried even when
 * there are none, since "no values at all" is a valid snapshot for a game with
 * no config template — it is not the same thing as a refusal.
 */
type LaunchCheck =
  { ok: true; values: ConfigValues | null } | { ok: false; reason: string };

/** Everything the recap insists on before the first turn is dealt. */
function checkLaunch(
  active: Extension[],
  scenarioByExtension: Record<ExtensionId, ExtensionScenarioId>,
  template: ConfigTemplate | null,
  fields: FieldSpec[],
  values: ConfigValues | null,
): LaunchCheck {
  // A scenario-based extension needs its scenario chosen.
  if (active.some(e => e.hasScenarios && !scenarioByExtension[e.id])) {
    return {
      ok: false,
      reason: "Choisis un scénario pour chaque extension qui en demande un.",
    };
  }

  // No template → nothing to snapshot; carry on with no values at all.
  if (template === null) {
    return { ok: true, values: null };
  }

  const parsed = validateConfigValues(fields, values ?? {});

  if (!parsed.success) {
    return {
      ok: false,
      reason: "Vérifie les attributs de la partie avant de lancer.",
    };
  }

  return { ok: true, values: parsed.data };
}

/**
 * The material a scenario keeps face down, which has to be taken out of the box
 * before anyone plays — the launch confirmation is the last thing read.
 */
function fogPile(board: FunnelBoard | null) {
  return board?.kind === "scenario" ? hiddenMaterial(board.board) : [];
}

/** One thing left to settle after the recap checks out, before the first turn. */
type PostRecap = "board" | "goals";

/** Those things, in the order they are asked for. */
function postRecapSteps(hasBoard: boolean, needsGoals: boolean): PostRecap[] {
  const steps: PostRecap[] = [];

  if (hasBoard) {
    steps.push("board");
  }

  if (needsGoals) {
    steps.push("goals");
  }

  return steps;
}

/** The base length of each stage, for a game that is played on a calendar. */
function baseSchedule(stages: StageSpec | null): number[] {
  return stages?.advance === "schedule" ? (stages.schedule ?? []) : [];
}

/**
 * Whichever of the post-recap steps is on screen. They are grouped here so the
 * recap itself only has to know that it has handed over, not which one to.
 */
function PostRecapStep({
  step,
  board,
  stages,
  schedule,
  catalogue,
  picks,
  creating,
  error,
  onPicks,
  onBack,
  onValidate,
}: Readonly<{
  step: PostRecap;
  board: FunnelBoard | null;
  stages: StageSpec | null;
  schedule: number[];
  catalogue: RoundGoal[];
  picks: StagePick[];
  creating: boolean;
  error: string | null;
  onPicks: (picks: StagePick[]) => void;
  onBack: () => void;
  onValidate: () => void;
}>) {
  // A game with no board never lists that step, so the guard is only there to
  // spare the caller a cast.
  if (step === "board" && board !== null) {
    return (
      <BoardStep
        board={board}
        creating={creating}
        error={error}
        onBack={onBack}
        onValidate={onValidate}
      />
    );
  }

  return (
    <StageGoalsStep
      stageLabel={stages?.label ?? DEFAULT_STAGE_LABEL}
      schedule={schedule}
      catalogue={catalogue}
      picks={picks}
      creating={creating}
      error={error}
      onPicks={onPicks}
      onBack={onBack}
      onValidate={onValidate}
    />
  );
}

/** What the recap's button promises: the launch, or the step it opens onto. */
function recapActionLabel(next: PostRecap | null): string {
  if (next === "board") {
    return "Choisis le plateau →";
  }

  if (next === "goals") {
    return "Choix des objectifs →";
  }

  return "Créer la partie";
}

/** The score to reach, whatever is blocking the launch, and the launch button. */
function RecapFooter({
  loading,
  target,
  invalid,
  error,
  creating,
  blocked,
  launchLabel,
  onChangeTarget,
  onLaunch,
}: Readonly<{
  loading: boolean;
  target: WinTargetView;
  invalid: string | null;
  error: string | null;
  creating: boolean;
  /** Something above holds the launch and says why (lopsided teams). */
  blocked: boolean;
  launchLabel: string;
  onChangeTarget: (value: number | undefined) => void;
  onLaunch: () => void;
}>): ReactNode {
  if (loading) {
    return null;
  }

  return (
    <>
      {target.bar ? (
        <WinTargetBar {...target.bar} onChange={onChangeTarget} />
      ) : null}

      <ErrorText message={invalid} />
      <ErrorText message={error} />

      <button
        type="button"
        disabled={creating || blocked}
        onClick={onLaunch}
        className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
      >
        {creating ? "Création…" : launchLabel}
      </button>
    </>
  );
}
