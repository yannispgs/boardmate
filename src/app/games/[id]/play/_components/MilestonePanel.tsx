"use client";

import { useState } from "react";
import { createPortal } from "react-dom";

import { Drawer } from "@/components/Drawer";
import { ErrorText } from "@/components/ErrorText";
import { FlagIcon } from "@/components/icons";
import { ModalHeader } from "@/components/ModalHeader";
import { iconLabelButtonClass, sectionHeadingClass } from "@/components/ui";
import type { BoardgameId, MilestoneSpec, PlayerId } from "@/lib/domain";
import {
  type MilestoneRow,
  milestoneRows,
  milestonesLeft,
} from "@/lib/game/milestones";
import { DrawPicker } from "./DrawPicker";
import { MilestoneCardList } from "./MilestoneCardList";
import type { MilestoneDraw } from "./use-milestone-draw";
import type { MilestoneLog } from "./use-milestones";

/**
 * The milestones of the game on the table (Terraforming Mars), handed out as
 * they are taken. It opens from the **left** edge, where what belongs to this
 * game alone lives — the right edge is the app's own (score, live stats, FAQ)
 * and is the same whatever is being played.
 *
 * The badge counts what is left rather than what is taken: three is all a game
 * ever gives out, and the question at the table is always how many remain.
 *
 * Its button hangs at the same height as the live-stats one opposite, not at
 * the top: the top-left corner already belongs to « ← Parties », and a button
 * there would sit on the way back out.
 *
 * A game that draws some of them (Everdell's special events) lists those apart,
 * under the ones it always offers, with the way to change the draw.
 *
 * A game that hands out no milestones has no panel, and that is settled here
 * rather than on the screen holding it: the panel *is* the milestones, so
 * whether there is one to draw is the panel's own question.
 */
export function MilestonePanel({
  spec,
  gameName,
  seats,
  log,
  draw,
  boardgameId,
  preparing,
}: Readonly<{
  /**
   * The milestones this party offers (see `offeredMilestones`), or null for a
   * game with none.
   */
  spec: MilestoneSpec | null;
  /** Named under the title, the same way every other panel says where it is. */
  gameName: string;
  seats: ReadonlyArray<{ id: PlayerId; name: string }>;
  log: MilestoneLog;
  /** How this party draws its special ones, or null when it draws none. */
  draw: MilestoneDraw | null;
  boardgameId: BoardgameId;
  /** No milestone is claimed before the game is launched. */
  preparing: boolean;
}>) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);

  if (spec === null || preparing) {
    return null;
  }

  const rows = milestoneRows(spec, log.claims);
  const left = milestonesLeft(spec, log.claims);

  function list(shown: MilestoneRow[]) {
    return (
      <MilestoneCardList
        rows={shown}
        seats={seats}
        priced={draw !== null}
        disabled={log.busy}
        onChange={log.setHolder}
        onPoints={log.setPoints}
      />
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Ouvrir les ${spec.label.toLowerCase()}s`}
        className="fixed left-3 top-[max(38%,calc(var(--update-h)+var(--offline-h)+0.75rem))] z-30 flex items-center justify-center rounded-full bg-indigo-600 p-3 text-white shadow-lg transition hover:bg-indigo-500"
      >
        <FlagIcon className="h-6 w-6" />
      </button>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        label={`${spec.label}s`}
        side="left"
      >
        <ModalHeader
          title={`${spec.label}s`}
          hint={gameName}
          badge={`${left} / ${spec.max}`}
          onClose={() => setOpen(false)}
        />

        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {remaining(left, spec)}
          </p>

          <ErrorText message={log.error} />

          {list(rows.filter(row => !row.drawn))}

          {draw === null ? null : (
            <section className="flex flex-col gap-3 border-t border-black/10 pt-4 dark:border-white/10">
              <div className="flex items-center justify-between gap-3">
                <h3 className={sectionHeadingClass}>
                  {draw.label}s spéciaux · {draw.picked}/{draw.size}
                </h3>

                <button
                  type="button"
                  onClick={() => setPicking(true)}
                  className={iconLabelButtonClass}
                >
                  {draw.picked === 0 ? "Choisir" : "Changer"}
                </button>
              </div>

              {list(rows.filter(row => row.drawn))}
            </section>
          )}
        </div>
      </Drawer>

      {/* On the page itself, as the drawer is: inside it the pop-up would be
          laid out within the sliding panel, and left in place it would open
          underneath. */}
      {picking && draw !== null
        ? createPortal(
            <DrawPicker
              draw={draw}
              boardgameId={boardgameId}
              onClose={() => setPicking(false)}
            />,
            document.body,
          )
        : null}
    </>
  );
}

/** What the badge means, spelled out: how many are still to be taken. */
function remaining(left: number, spec: MilestoneSpec): string {
  const name = spec.label.toLowerCase();

  if (left === 0) {
    return `Les ${spec.max} ${name}s ont été pris.`;
  }

  // Not all worth the same: each one says what it pays.
  if (spec.draw !== undefined) {
    return left === 1
      ? `Encore un ${name} à prendre.`
      : `Encore ${left} ${name}s à prendre.`;
  }

  return left === 1
    ? `Encore un ${name} à prendre, à ${spec.points} points.`
    : `Encore ${left} ${name}s à prendre, à ${spec.points} points chacun.`;
}
