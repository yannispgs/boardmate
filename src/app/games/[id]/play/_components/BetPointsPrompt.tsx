"use client";

import { useState } from "react";

import { DialogActions } from "@/components/DialogActions";
import { DraftNotice } from "@/components/DraftNotice";
import { Modal } from "@/components/Modal";
import type { PlayerId, StageBet } from "@/lib/domain";
import { betValues, betWin, withHedge } from "@/lib/game/bet";
import type { StageEntry } from "@/lib/game/stage-tally";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { playerFields, playerMap, playerValues } from "@/lib/ui/count-draft";
import { z } from "@/lib/zod";

import { BetPointsRow } from "../../../_components/BetPointsRow";
import { PointsWheelPanel } from "../../../_components/PointsWheelPanel";

/**
 * The end of a donne played on bets (Luz): what each player's bet paid, and
 * whether they took the safety token. Never the bet nor the tricks — the
 * points alone say how the bet went.
 *
 * A player's points are picked on a wheel of only what the rules can pay that
 * donne, which the token changes: the wheel takes the place of the list while
 * it is open, rather than a second modal stacked on this one.
 *
 * Under `draftForm`, what is picked is kept on the phone until the donne is
 * written down or the prompt cancelled.
 */
export function BetPointsPrompt({
  draftForm,
  stage,
  stageLabel,
  players,
  bet,
  initial,
  initialHedged,
  validate,
  disabled,
  confirmLabel,
  onConfirm,
  onCancel,
}: Readonly<{
  /** Where what is picked is kept; nowhere without one. */
  draftForm?: string;
  stage: number;
  /** What the box calls a manche (« Donne »). */
  stageLabel: string;
  players: Array<{ id: PlayerId; name: string }>;
  bet: StageBet;
  /** Points already entered for this donne, by player. */
  initial: Record<string, number>;
  /** Who already took the token on this donne, by player. */
  initialHedged: Record<string, boolean>;
  validate: (entries: StageEntry[]) => string | null;
  disabled: boolean;
  /** What validating does next. */
  confirmLabel: string;
  onConfirm: (points: StageEntry[]) => void;
  onCancel: () => void;
}>) {
  const unit = stageLabel.toLowerCase();
  const [points, setPoints] = useState<Record<string, number>>(initial);
  const [hedged, setHedged] = useState(initialHedged);
  // The player whose points are on the wheel, if any.
  const [editing, setEditing] = useState<PlayerId | null>(null);

  // The form it was opened as — see StagePointsPrompt.
  const [form] = useState(draftForm ?? null);
  const draft = useFormDraft<Record<string, number | boolean>>({
    form,
    fields: {
      ...playerFields(
        "points",
        players,
        name => `Points de ${name}`,
        z.number(),
      ),
      ...playerFields(
        "hedged",
        players,
        name => `${bet.hedgeLabel} de ${name}`,
        z.boolean(),
      ),
    },
    value: {
      ...playerValues("points", players, points),
      ...playerValues(
        "hedged",
        players,
        Object.fromEntries(players.map(p => [p.id, hedged[p.id] === true])),
      ),
    },
    onResume: values => {
      setPoints(playerMap("points", players, values));
      setHedged(playerMap("hedged", players, values));
    },
  });

  function cancel() {
    draft.forget();
    onCancel();
  }

  const missing = players.some(p => points[p.id] === undefined);
  const entries = players.map(p => ({
    playerId: p.id,
    points: points[p.id] ?? 0,
    hedged: hedged[p.id] === true,
  }));
  const refused = missing
    ? "Il manque les points de certains joueurs."
    : validate(entries);
  const editedName = players.find(p => p.id === editing)?.name ?? "";

  return (
    <Modal
      onClose={cancel}
      label={`Points de la ${unit} ${stage}`}
      className="w-full max-w-sm rounded-xl border border-black/10 bg-white p-5 shadow-xl dark:border-white/10 dark:bg-zinc-900"
    >
      {editing === null ? (
        <>
          <h2 className="text-base font-semibold">
            Fin de la {unit} {stage}
          </h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {bet.win * stage} pour un pari réussi, {bet.hedgedWin * stage} avec
            le {bet.hedgeLabel.toLowerCase()}, sinon −{bet.missPerTrick} par pli
            d&apos;écart.
          </p>

          <div className="mt-3 empty:hidden">
            <DraftNotice draft={draft} />
          </div>

          <ul className="mt-4 flex flex-col gap-2">
            {players.map(p => (
              <BetPointsRow
                key={p.id}
                player={p}
                stageName={`${unit} ${stage}`}
                points={points[p.id] ?? null}
                hedged={hedged[p.id] === true}
                hedgeLabel={bet.hedgeLabel}
                disabled={disabled}
                onEdit={() => setEditing(p.id)}
                onHedged={next => {
                  setHedged(current => ({ ...current, [p.id]: next }));
                  // A won bet stays won, at the token's rate.
                  setPoints(current => {
                    const moved = withHedge(
                      bet,
                      stage,
                      current[p.id] ?? null,
                      next,
                    );

                    return moved === null
                      ? current
                      : { ...current, [p.id]: moved };
                  });
                }}
              />
            ))}
          </ul>

          {refused === null ? null : (
            <p className="mt-3 text-rose-600 text-sm dark:text-rose-400">
              {refused}
            </p>
          )}

          <DialogActions
            confirmLabel={confirmLabel}
            disabled={disabled || refused !== null}
            onConfirm={() => onConfirm(entries)}
            onCancel={cancel}
          />
        </>
      ) : (
        <PointsWheelPanel
          key={editing}
          title={`${editedName} — ${unit} ${stage}`}
          values={betValues(bet, stage, hedged[editing] === true)}
          initial={
            points[editing] ?? betWin(bet, stage, hedged[editing] === true)
          }
          onConfirm={next => {
            setPoints(current => ({ ...current, [editing]: next }));
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}
    </Modal>
  );
}
