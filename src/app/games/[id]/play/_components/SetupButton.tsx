"use client";

import { useState } from "react";
import { Modal } from "@/components/Modal";
import { ModalHeader } from "@/components/ModalHeader";
import type { Boardgame, ExtensionId } from "@/lib/domain";
import { scopeKey, scopeLabel, setupSteps } from "@/lib/game/faq";
import type { UseFaq } from "@/lib/hooks/use-faq";

/**
 * The game's setup steps, one tap away while the table is still setting up:
 * a button at the top of the play screen, under « Préparation », opening them
 * in a pop-up. Not pinned to a corner like the FAQ's: the top-left one is
 * where « ← Parties » sits. Written in the
 * FAQ (as « Mise en place » entries of the game and of its extensions), read
 * here without hunting for them. Nothing at all for a game with no steps
 * written; the play screen stops rendering it once the game is launched.
 */
export function SetupButton({
  faq,
  boardgame,
  extensions,
}: Readonly<{
  /**
   * The FAQ the play screen already holds, shared with its panel: a step
   * written there during the preparation shows up here at once.
   */
  faq: UseFaq;
  boardgame: Boardgame;
  /** The extensions this game is played with: their steps join the game's. */
  extensions: Array<{ id: ExtensionId; name: string }>;
}>) {
  const { entries } = faq;
  const [open, setOpen] = useState(false);
  const sections = setupSteps(
    entries,
    boardgame.id,
    extensions.map(e => e.id),
  );

  if (sections.length === 0) {
    return null;
  }

  const close = () => setOpen(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-full bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-400"
      >
        <span aria-hidden="true">📋</span>
        <span>Mise en place</span>
      </button>

      {open ? (
        <Modal
          onClose={close}
          label="Mise en place"
          className="flex max-h-[min(85vh,100%)] w-full max-w-sm flex-col overflow-hidden rounded-xl border border-black/10 bg-white shadow-xl dark:border-white/10 dark:bg-zinc-900"
        >
          <ModalHeader
            title="Mise en place"
            hint={boardgame.name}
            onClose={close}
          />

          <div className="flex flex-col gap-4 overflow-y-auto p-4">
            {sections.map(section => (
              <section
                key={scopeKey(section.scope)}
                className="flex flex-col gap-2"
              >
                {section.scope.kind === "extension" ? (
                  <h3 className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                    {scopeLabel(section.scope, [boardgame], extensions)}
                  </h3>
                ) : null}
                <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm">
                  {section.entries.map(step => (
                    <li key={step.id}>
                      <span className="font-medium">{step.question}</span>
                      <p className="whitespace-pre-wrap text-zinc-600 dark:text-zinc-300">
                        {step.answer}
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
