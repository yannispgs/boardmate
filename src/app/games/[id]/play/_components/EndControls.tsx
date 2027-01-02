"use client";

import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DraftNotice } from "@/components/DraftNotice";
import type {
  MilestoneClaim,
  PlayerId,
  PopulatedGame,
  ScoreSheetItem,
  ScoringSpec,
  StageScore,
} from "@/lib/domain";
import { milestonePrefill } from "@/lib/game/milestones";
import { typedLeader } from "@/lib/game/party-outcome";
import {
  derivedKeys,
  mergePrefill,
  scoreDirectionOf,
  winnerDirection,
} from "@/lib/game/scoring";
import { stageGoalPrefill } from "@/lib/game/stage";
import { teamLabel, teamTotals } from "@/lib/game/team-mode";
import { completingScore, totalSumError } from "@/lib/game/total-sum";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import {
  countDraftForm,
  playerFields,
  playerMap,
  playerValues,
} from "@/lib/ui/count-draft";
import { type DraftFields, draftId } from "@/lib/ui/form-draft";
import { toggled } from "@/lib/ui/selection";
import { z } from "@/lib/zod";
import { CategoryScoreEntry } from "../../../_components/CategoryScoreEntry";
import { PairScoreEntry } from "../../../_components/PairScoreEntry";
import { namedPlayers } from "./named-players";
import { stageTally } from "./stage-tallies";
import type { EndFlowState } from "./use-end-flow";

/** What a phone that is not counting the points is told. */
const OTHER_COUNTING =
  "Un autre joueur est déjà en train de compter les points.";

/** What the winner pick keeps on the phone. */
const WINNER_FIELDS: DraftFields<{ winners: PlayerId[] }> = {
  winners: { label: "Gagnant", schema: z.array(draftId<PlayerId>()) },
};

/**
 * How the game ends depends on how it is scored: a shared outcome for a
 * cooperative game, one of the two end-of-game sheets, a plain final total, or
 * — when nothing is scored at all — a winner named by the table.
 *
 * Only one phone at the table counts the points at a time. On the others the
 * button is greyed out, and a form opened before they heard of it can be
 * filled in but not handed in.
 */
export function EndControls(
  props: Readonly<{
    game: PopulatedGame;
    flow: EndFlowState;
    milestoneClaims: MilestoneClaim[];
    stageScores: StageScore[];
    /** Where the sheet's read-only goal line is corrected, or nothing. */
    goalCorrection?: ReactNode;
    /** The sheet's read-only goal line was tapped. */
    onGoalLineTap?: () => void;
    /** The party is already stopped: nothing here ends it any more. */
    stopped?: boolean;
    disabled: boolean;
  }>,
) {
  const { scoring } = props.flow;
  const taken = scoring.holder === "other";

  return (
    <>
      <EndControl
        {...props}
        // Asked for and not given yet, or given to somebody else.
        submitBlocked={scoring.holder !== "me"}
        closed={props.disabled || taken}
      />
      {taken ? <ScoringTaken flow={props.flow} /> : null}
    </>
  );
}

function EndControl({
  game,
  flow,
  milestoneClaims,
  stageScores,
  goalCorrection,
  onGoalLineTap,
  stopped = false,
  disabled,
  submitBlocked,
  closed,
}: Readonly<{
  game: PopulatedGame;
  flow: EndFlowState;
  /**
   * The milestones taken during play, as the panel currently holds them — not
   * as they were loaded, since nothing reloads the game between a claim and the
   * moment the points are counted.
   */
  milestoneClaims: MilestoneClaim[];
  /**
   * The manche goals scored so far, likewise held live: the last manche is
   * entered on the very turn the game ends, with no reload in between.
   */
  stageScores: StageScore[];
  goalCorrection?: ReactNode;
  onGoalLineTap?: () => void;
  stopped?: boolean;
  disabled: boolean;
  /** The form's last button is greyed out: this phone is not counting. */
  submitBlocked: boolean;
  /** The closed button is greyed out: busy, or another phone is counting. */
  closed: boolean;
}>) {
  const players = namedPlayers(game);
  const scoring = game.boardgame.scoring;
  const finalScoring = scoring?.timing === "final" ? scoring : null;

  // Cooperative games end on a shared outcome, not by picking a winner.
  if (game.boardgame.kind === "cooperative") {
    return (
      <CoopEnd
        open={flow.entryOpen}
        onOpenChange={flow.setEntryOpen}
        onEnd={flow.endCoop}
        disabled={disabled}
        submitBlocked={submitBlocked}
        closed={closed}
      />
    );
  }

  if (finalScoring?.entry === "pairs") {
    return (
      <>
        <CountPointsButton
          onClick={() => flow.setEntryOpen(true)}
          disabled={closed}
        />
        {flow.entryOpen ? (
          <PairScoreEntry
            draftForm={countDraftForm(game.id, "piles")}
            seats={players}
            onSubmit={flow.finishPairs}
            onCancel={() => flow.setEntryOpen(false)}
            disabled={disabled}
            submitBlocked={submitBlocked}
          />
        ) : null}
      </>
    );
  }

  if (finalScoring?.entry === "categories" && finalScoring.sheet) {
    return (
      <>
        <CountPointsButton
          onClick={() => flow.setEntryOpen(true)}
          disabled={closed}
        />
        {flow.entryOpen ? (
          <CategoryScoreEntry
            draftForm={countDraftForm(game.id, "sheet")}
            players={players}
            sheet={finalScoring.sheet}
            initial={categoryPrefill(
              game,
              finalScoring.sheet,
              milestoneClaims,
              stageScores,
            )}
            readOnlyKeys={derivedKeys(finalScoring.sheet, "stageGoals")}
            grid={finalScoring.grid}
            teamMode={game.mode === "teams"}
            aside={goalCorrection}
            onLockedCell={onGoalLineTap}
            onSubmit={flow.finishCategories}
            onCancel={() => flow.setEntryOpen(false)}
            disabled={disabled}
            submitBlocked={submitBlocked}
          />
        ) : null}
      </>
    );
  }

  // A game counted manche by manche has already been scored, manche after
  // manche: asking for a total at the end would ask the table to add up what
  // the app is holding. It ends on those sums, and on nothing else.
  if (finalScoring && game.boardgame.stages?.advance === "manual") {
    const tally = stageTally(
      game,
      players,
      scoreDirectionOf(game.boardgame.scoring),
    );

    return (
      <EndGameButton
        onClick={() => void flow.finishTally(tally.end(stageScores))}
        disabled={closed}
      />
    );
  }

  if (finalScoring) {
    return (
      <ScoreEntry
        draftForm={countDraftForm(game.id, "totals")}
        players={players}
        scoring={finalScoring}
        onEnd={flow.finishTypedTotals}
        disabled={disabled}
        submitBlocked={submitBlocked}
        closed={closed}
        open={flow.entryOpen}
        onOpenChange={flow.setEntryOpen}
      />
    );
  }

  return (
    <WinnerPicker
      draftForm={countDraftForm(game.id, "winner")}
      players={players}
      teams={pickableTeams(game)}
      stopped={stopped}
      onPick={flow.endByHand}
      disabled={disabled}
      submitBlocked={submitBlocked}
      closed={closed}
      open={flow.entryOpen}
      onOpenChange={flow.setEntryOpen}
    />
  );
}

/**
 * What the category sheet opens with: the milestones taken during play and the
 * manche goals already scored, both counted by the app.
 */
function categoryPrefill(
  game: PopulatedGame,
  sheet: ScoreSheetItem[],
  milestoneClaims: MilestoneClaim[],
  stageScores: StageScore[],
) {
  const milestones = game.boardgame.milestones;

  return mergePrefill([
    milestones === null ? {} : milestonePrefill(milestones, milestoneClaims),
    stageGoalPrefill(
      sheet,
      game.players.map(p => p.playerId),
      stageScores,
    ),
  ]);
}

/**
 * The teams of a party played in teams, as the hand picker offers them;
 * undefined in a classic party, which the picker reads player by player.
 */
function pickableTeams(game: PopulatedGame): PickableTeam[] | undefined {
  if (game.mode !== "teams") {
    return undefined;
  }

  const named = namedPlayers(game);

  return teamTotals(
    game.players.flatMap(p =>
      p.team === null ? [] : [{ playerId: p.playerId, team: p.team, score: 0 }],
    ),
  ).map(t => ({
    team: t.team,
    members: t.members,
    label: teamLabel(
      t.members.map(id => named.find(p => p.id === id)?.name ?? ""),
    ),
  }));
}

interface PickableTeam {
  team: number;
  members: PlayerId[];
  /** « Lulu + Yannou ». */
  label: string;
}

function WinnerPicker({
  draftForm,
  players,
  teams,
  stopped,
  onPick,
  disabled,
  submitBlocked,
  closed,
  open,
  onOpenChange,
}: Readonly<{
  draftForm: string;
  players: { id: PlayerId; name: string }[];
  /**
   * A party played in teams: teams are offered instead of players, picking
   * one crowns all its members, picking every team is a shared win.
   */
  teams?: PickableTeam[];
  stopped: boolean;
  onPick: (ids: PlayerId[]) => void;
  disabled: boolean;
  submitBlocked: boolean;
  closed: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>) {
  const [picked, setPicked] = useState<PlayerId[]>([]);
  // The pick outlives the closing, so it is kept all along.
  const draft = useFormDraft({
    form: draftForm,
    fields: WINNER_FIELDS,
    value: { winners: picked },
    onResume: ({ winners }) => setPicked(winners),
  });

  const toggle = (id: PlayerId) => {
    setPicked(ids => toggled(ids, id));
  };

  function cancel() {
    draft.forget();
    setPicked([]);
    onOpenChange(false);
  }

  if (!open) {
    return (
      <EndGameButton
        // Once stopped, the party is already over: this only names its
        // winner.
        label={stopped ? "Désigner le gagnant" : undefined}
        onClick={() => onOpenChange(true)}
        disabled={closed}
      />
    );
  }

  const toggleTeam = (members: PlayerId[]) => {
    setPicked(ids =>
      members.every(id => ids.includes(id))
        ? ids.filter(id => !members.includes(id))
        : [...ids, ...members.filter(id => !ids.includes(id))],
    );
  };

  return (
    <div className="flex w-full max-w-xs flex-col gap-2 rounded-xl border border-black/10 p-4 dark:border-white/10">
      <p className="text-sm font-semibold">
        {teams ? "Quelle équipe a gagné ?" : "Qui a gagné ?"}
      </p>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        {teams
          ? "Plusieurs équipes = victoire partagée."
          : "Plusieurs noms = victoire partagée."}
      </p>
      <DraftNotice draft={draft} />
      {teams?.map(t => {
        const won = t.members.every(id => picked.includes(id));

        return (
          <button
            key={t.team}
            type="button"
            aria-pressed={won}
            disabled={disabled}
            onClick={() => toggleTeam(t.members)}
            className={`flex flex-col rounded-lg border px-3 py-2 text-left transition disabled:opacity-60 ${
              won
                ? "border-amber-500 bg-amber-500/10 font-semibold"
                : "border-black/10 hover:border-indigo-400 dark:border-white/10"
            }`}
          >
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Équipe {t.team}
            </span>
            <span>
              {won ? "🏆 " : ""}
              {t.label}
            </span>
          </button>
        );
      })}
      {(teams ? [] : players).map(p => {
        const isWinner = picked.includes(p.id);

        return (
          <button
            key={p.id}
            type="button"
            disabled={disabled}
            onClick={() => toggle(p.id)}
            className={`rounded-lg border px-3 py-2 text-left transition disabled:opacity-60 ${
              isWinner
                ? "border-amber-500 bg-amber-500/10 font-semibold"
                : "border-black/10 hover:border-indigo-400 dark:border-white/10"
            }`}
          >
            {isWinner ? "🏆 " : ""}
            {p.name}
          </button>
        );
      })}
      <button
        type="button"
        disabled={disabled || submitBlocked || picked.length === 0}
        onClick={() => onPick(picked)}
        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
      >
        Terminer
      </button>
      <CancelLink onClick={cancel} />
    </div>
  );
}

/**
 * End-of-game control for a cooperative game: no individual winner, just a
 * shared outcome — the whole table wins together or loses together. Once
 * opened, it offers a common victory or a defeat (both end the game via
 * `onEnd`), or cancels back to the play screen.
 */
function CoopEnd({
  open,
  onOpenChange,
  onEnd,
  disabled,
  submitBlocked,
  closed,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnd: (won: boolean) => void;
  disabled: boolean;
  submitBlocked: boolean;
  closed: boolean;
}>) {
  if (!open) {
    return (
      <EndGameButton onClick={() => onOpenChange(true)} disabled={closed} />
    );
  }

  return (
    <div className="flex w-full max-w-xs flex-col gap-2 rounded-xl border border-black/10 p-4 dark:border-white/10">
      <p className="text-sm font-semibold">Résultat de la partie</p>
      <button
        type="button"
        disabled={disabled || submitBlocked}
        onClick={() => onEnd(true)}
        className="rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-emerald-400 disabled:opacity-60"
      >
        🎉 Victoire commune
      </button>
      <button
        type="button"
        disabled={disabled || submitBlocked}
        onClick={() => onEnd(false)}
        className="rounded-lg border border-black/10 px-3 py-2 text-sm transition hover:border-rose-400 disabled:opacity-60 dark:border-white/10"
      >
        😔 Défaite
      </button>
      <CancelLink onClick={() => onOpenChange(false)} />
    </div>
  );
}

/**
 * Opens the end-of-game scoresheet — whichever of the two the game uses. Same
 * button either way: from the table's point of view it is the one moment where
 * the points get counted.
 */
function CountPointsButton({
  onClick,
  disabled,
}: Readonly<{
  onClick: () => void;
  disabled: boolean;
}>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-black transition hover:bg-amber-300 disabled:opacity-60"
    >
      Compter les points
    </button>
  );
}

/**
 * End-of-game score entry for a game scored at the end (final total). Each
 * player gets a number; the leader (by the win condition's direction) is
 * proposed as winner — several of them while the table is level, which the
 * tie-break prompt settles afterwards. Tapping a name names that player winner
 * outright (house rules). Ends once every score is in, and — for a game whose
 * points are one pile shared out (Papayoo) — once they add up to it.
 *
 * Dealing the next party is offered afterwards, on the finished party's own
 * screen: it used to be a second button here, which only the games scored this
 * way could ever have.
 */
function ScoreEntry({
  draftForm,
  players,
  scoring,
  onEnd,
  disabled,
  submitBlocked,
  closed,
  open,
  onOpenChange,
}: Readonly<{
  draftForm: string;
  players: { id: PlayerId; name: string }[];
  scoring: ScoringSpec;
  onEnd: (
    scores: Array<{ playerId: PlayerId; score: number }>,
    override: PlayerId | null,
  ) => void;
  disabled: boolean;
  submitBlocked: boolean;
  closed: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>) {
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [override, setOverride] = useState<PlayerId | null>(null);
  // The totals outlive the closing, so they are kept all along.
  const draft = useFormDraft<Record<string, string | null>>({
    form: draftForm,
    fields: {
      ...playerFields("score", players, name => `Score de ${name}`, z.string()),
      winner: { label: "Gagnant", schema: draftId<PlayerId>().nullable() },
    },
    value: {
      ...playerValues(
        "score",
        players,
        Object.fromEntries(players.map(p => [p.id, raw[p.id] ?? ""])),
      ),
      winner: override,
    },
    onResume: values => {
      setRaw(playerMap("score", players, values));
      setOverride(values.winner as PlayerId | null);
    },
  });

  const typed = players.map(p => {
    const text = raw[p.id] ?? "";
    const n = Number(text.trim());

    return {
      player: p,
      text,
      score: text.trim() !== "" && Number.isFinite(n) ? n : null,
    };
  });
  // The last score of a shared pile is a subtraction, not a count — so the form
  // does it. `null` in every other case, which makes filling the box in a plain
  // fallback rather than a special path.
  const completing = completingScore(typed, scoring);
  const fields = typed.map(field => {
    const score = field.score ?? completing;

    return {
      ...field,
      score,
      // Shown as though it had been typed: the sheet has to read as a whole
      // before it is recorded. It is a proposal — typing over it replaces it,
      // and emptying the box brings it back.
      text: field.score === null && score !== null ? String(score) : field.text,
    };
  });
  const entries = fields.map(f => ({ playerId: f.player.id, score: f.score }));
  const allEntered = entries.every(e => e.score !== null);
  const refused = totalSumError(entries, scoring);
  // While a score is missing the leader can't be trusted, so highlight nobody —
  // and level leaders are left uncrowned too, so the form doesn't give the ex
  // æquo away before the reveal reaches the place they share.
  const leader = typedLeader(entries, winnerDirection(scoring.winCondition));
  const highlighted = override ?? leader;
  const blocked = disabled || submitBlocked || !allEntered || refused !== null;

  /** Hands the party in, on the scores as the form finally reads them. */
  function finish() {
    onEnd(
      entries.map(e => ({ playerId: e.playerId, score: e.score ?? 0 })),
      override,
    );
  }

  function cancel() {
    draft.forget();
    setRaw({});
    setOverride(null);
    onOpenChange(false);
  }

  if (!open) {
    // Nothing ends here yet: this button opens a sheet the table still has to
    // fill in. Naming it after the ending made it look like the last tap.
    return (
      <EndGameButton
        label="Entrer les scores"
        onClick={() => onOpenChange(true)}
        disabled={closed}
      />
    );
  }

  return (
    <div className="flex w-full max-w-xs flex-col gap-2 rounded-xl border border-black/10 p-4 dark:border-white/10">
      <p className="text-sm font-semibold">Scores de fin</p>
      <DraftNotice draft={draft} />
      {fields.map(({ player: p, text }) => {
        const isWinner = highlighted === p.id;

        return (
          <div key={p.id} className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOverride(p.id)}
              className={`min-w-0 flex-1 truncate text-left text-sm ${
                isWinner
                  ? "font-semibold text-amber-600 dark:text-amber-500"
                  : ""
              }`}
            >
              {isWinner ? "🏆 " : ""}
              {p.name}
            </button>
            <input
              type="number"
              inputMode="numeric"
              value={text}
              onChange={e => setRaw(s => ({ ...s, [p.id]: e.target.value }))}
              aria-label={`Score de ${p.name}`}
              className="w-20 rounded-lg border border-black/15 bg-white px-2 py-1 text-right outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900"
            />
          </div>
        );
      })}
      {refused === null ? null : (
        <p className="text-xs text-rose-600 dark:text-rose-400">{refused}</p>
      )}
      <button
        type="button"
        disabled={blocked}
        onClick={finish}
        className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
      >
        Terminer
      </button>
      <CancelLink onClick={cancel} />
    </div>
  );
}

/**
 * The closed state every end control shares: one button that opens it. It says
 * what the tap actually does, which is not always ending the game — a sheet to
 * fill in first deserves to say so.
 */
function EndGameButton({
  onClick,
  label = "Terminer la partie",
  disabled = false,
}: Readonly<{ onClick: () => void; label?: string; disabled?: boolean }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-black transition hover:bg-amber-300 disabled:opacity-60"
    >
      {label}
    </button>
  );
}

function CancelLink({ onClick }: Readonly<{ onClick: () => void }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-xs text-zinc-500 hover:underline"
    >
      Annuler
    </button>
  );
}

/**
 * Under the greyed-out button, on a phone that is not counting: who has the
 * form, and — ten minutes on, for a phone that has gone quiet — the way to take
 * it back.
 */
function ScoringTaken({ flow }: Readonly<{ flow: EndFlowState }>) {
  const [asking, setAsking] = useState(false);

  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <p className="text-xs text-amber-600 dark:text-amber-400">
        {OTHER_COUNTING}
      </p>
      {flow.scoring.canTakeOver ? (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
        >
          Reprendre la main
        </button>
      ) : null}
      {asking ? (
        <ConfirmDialog
          message="Un autre joueur compte les points depuis plus de 10 minutes. Reprendre la main ?"
          warning="Ce qu'il a saisi sur son téléphone ne pourra plus être enregistré."
          confirmLabel="Reprendre la main"
          onConfirm={() => {
            setAsking(false);
            void flow.takeOverScoring();
          }}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </div>
  );
}
