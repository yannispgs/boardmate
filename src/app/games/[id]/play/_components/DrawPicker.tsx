"use client";

import { useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { PlusIcon } from "@/components/icons";
import { Modal } from "@/components/Modal";
import { ModalHeader } from "@/components/ModalHeader";
import { iconLabelButtonClass, modalCardClass } from "@/components/ui";
import type { BoardgameId } from "@/lib/domain";
import {
  type DrawChoice,
  milestoneWords,
  type TypedMilestone,
} from "@/lib/game/milestones";
import { useMyPermissions } from "@/lib/hooks/use-my-permissions";

import { DrawChoiceCardList } from "./DrawChoiceCardList";
import { DrawnMilestoneForm, NEW_MILESTONE } from "./DrawnMilestoneForm";
import type { MilestoneDraw } from "./use-milestone-draw";

/** The right the database asks for to change what a game scores. */
const MAY_CHANGE_LIST = "boardgames.updateScoring";

/**
 * Picks the milestones this party plays with (Everdell's special events) from
 * the list kept on the game. The list starts empty and is the table's own: one
 * that is missing is typed in here, once, and found again by the next parties —
 * by somebody who may edit the game, and who can put it right or take it out
 * here too. The others only pick.
 */
export function DrawPicker({
  draw,
  boardgameId,
  onClose,
}: Readonly<{
  draw: MilestoneDraw;
  boardgameId: BoardgameId;
  onClose: () => void;
}>) {
  const { can } = useMyPermissions();
  const mayChange = can(MAY_CHANGE_LIST);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // Looked up rather than kept: another phone may have taken it out meanwhile.
  const edited = draw.choices.find(c => c.key === editing);
  const typing = adding || edited !== undefined;
  const words = milestoneWords(draw.label);
  const title = `${draw.label}s spéciaux`;

  return (
    <Modal
      onClose={onClose}
      // A half-typed entry is not thrown away by a tap beside the card.
      dismissable={!typing}
      label={title}
      className={`${modalCardClass} max-w-sm`}
    >
      <ModalHeader
        title={title}
        hint={`Ceux de cette partie : ${draw.size} au plus`}
        badge={`${draw.picked} / ${draw.size}`}
        onClose={onClose}
      />

      <div className="flex flex-col gap-3 overflow-y-auto p-4">
        <ErrorText message={draw.error} />

        {draw.choices.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {emptyText(words.one, mayChange)}
          </p>
        ) : (
          <DrawChoiceCardList
            choices={draw.choices}
            disabled={draw.busy}
            onToggle={(key, drawn) => void draw.toggle(key, drawn)}
            onEdit={mayChange ? setEditing : null}
            // One form at a time: what is half typed in it stays in sight.
            editable={!typing}
            editing={edited?.key ?? null}
            editor={
              edited === undefined ? null : (
                <DrawnMilestoneForm
                  form={`milestone.${boardgameId}.${edited.key}`}
                  title={`Corriger ${words.this}`}
                  opensOn={typedOf(edited)}
                  saveLabel="Enregistrer"
                  busy={draw.busy}
                  onSave={typed => draw.edit(edited.key, typed)}
                  onRemove={() => draw.remove(edited.key)}
                  onDone={() => setEditing(null)}
                />
              )
            }
          />
        )}

        {adding ? (
          <DrawnMilestoneForm
            form={`milestone.${boardgameId}`}
            title="À ajouter à la liste"
            opensOn={NEW_MILESTONE}
            saveLabel="Ajouter"
            busy={draw.busy}
            onSave={draw.add}
            onDone={() => setAdding(false)}
          />
        ) : null}

        {mayChange && !typing ? (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className={`${iconLabelButtonClass} self-start`}
          >
            <PlusIcon className="h-4 w-4" />
            Ajouter un {words.one}
          </button>
        ) : null}
      </div>
    </Modal>
  );
}

/** One of the list as its form opens on it. */
function typedOf({ label, hint, points }: DrawChoice): TypedMilestone {
  return { label, hint, points };
}

/** What an empty list says, to somebody who can fill it or not. */
function emptyText(noun: string, mayAdd: boolean): string {
  return mayAdd
    ? `La liste est vide. Ajoute chaque ${noun} la première fois qu'il sort : il sera proposé aux parties suivantes.`
    : `La liste est vide. Quelqu'un qui peut modifier le score du jeu doit d'abord y ajouter un ${noun}.`;
}
