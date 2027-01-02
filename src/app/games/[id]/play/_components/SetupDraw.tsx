"use client";

import { useState } from "react";

import type { BoardgameId } from "@/lib/domain";

import { DrawPicker } from "./DrawPicker";
import type { MilestoneDraw } from "./use-milestone-draw";

/**
 * Drawing the special events is part of setting the box up, so the picker opens
 * from « Préparation », beside « Mise en place ». Nothing has to be picked for
 * the party to start: the panel opens the same picker all game long.
 */
export function SetupDraw({
  draw,
  boardgameId,
}: Readonly<{
  /** Null for a game that draws nothing. */
  draw: MilestoneDraw | null;
  boardgameId: BoardgameId;
}>) {
  const [open, setOpen] = useState(false);

  if (draw === null) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-full bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-400"
      >
        <span aria-hidden="true">🎴</span>
        <span>{draw.label}s spéciaux</span>
        <span className="tabular-nums">
          {draw.picked}/{draw.size}
        </span>
      </button>

      {open ? (
        <DrawPicker
          draw={draw}
          boardgameId={boardgameId}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
