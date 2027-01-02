"use client";

import { useState } from "react";

import { DraftNotice } from "@/components/DraftNotice";
import { Drawer } from "@/components/Drawer";
import { ErrorText } from "@/components/ErrorText";
import { OptionPicker, type PickerOption } from "@/components/OptionPicker";
import type { GameTurnId, PopulatedGame } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { formatDuration } from "@/lib/game/format-time";
import {
  type TimeCorrection as Correction,
  correctTotal,
  correctTurns,
  localInputOf,
  parseClock,
  partyPlayTime,
  shiftedDates,
  timeCorrectable,
  turnPlace,
} from "@/lib/game/time-correction";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import { useMyPermissions } from "@/lib/hooks/use-my-permissions";
import { getGameRepository } from "@/lib/repositories";
import { TIME_CORRECTION_FIELDS } from "@/lib/ui/party-draft";

type DurationMode = "total" | "turns";

const MODES: PickerOption<DurationMode>[] = [
  { value: "total", label: "Totale" },
  { value: "turns", label: "Tour par tour" },
];

const INPUT =
  "rounded-lg border border-black/15 bg-white px-2 py-1 text-sm outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900";

/**
 * The way in, on the end screen: a discreet link, and the sheet it opens. Only
 * for whoever may rewrite a finished party — nothing at all for anyone else.
 */
export function TimeCorrectionEntry({
  game,
  onReload,
}: Readonly<{
  game: PopulatedGame;
  onReload: () => void;
}>) {
  const permissions = useMyPermissions();
  const [open, setOpen] = useState(false);

  if (permissions.loading || !permissions.can("games.updateDone")) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm text-zinc-500 underline-offset-2 hover:underline dark:text-zinc-400"
      >
        Corriger la date ou la durée
      </button>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        label="Corriger la date ou la durée"
        side="bottom"
      >
        {/* Mounted only while open: reopened, it seeds itself afresh from the
            corrected party rather than from the one it replaced. */}
        {open ? (
          <TimeCorrection
            game={game}
            onCancel={() => setOpen(false)}
            onSaved={() => {
              setOpen(false);
              onReload();
            }}
          />
        ) : null}
      </Drawer>
    </>
  );
}

/**
 * Correcting a finished party's date and length, after a slip at the table: a
 * party typed in on the wrong evening, a turn nobody closed while the table went
 * for dinner.
 *
 * The date moves the whole party — its launch and its end with it — so it keeps
 * its length. The length is corrected either turn by turn, or as a total that
 * every turn follows in proportion. A party added after the fact recorded no
 * turn, so it has no length to correct: only its date is offered.
 *
 * The caller decides whether this may be offered at all (the permission).
 */
export function TimeCorrection({
  game,
  onCancel,
  onSaved,
}: Readonly<{
  game: PopulatedGame;
  onCancel: () => void;
  onSaved: () => void;
}>) {
  const seedStart = localInputOf(game.startedAt);
  const playTime = partyPlayTime(game);
  const seedTotal = formatDuration(playTime);
  // Each turn named as the play screen named it — « Génération 4 » on
  // Terraforming Mars — so the one left running is found where it was.
  const placeOf = (t: (typeof game.turns)[number]) =>
    turnPlace(t, game.boardgame.stages, game.stages);
  const timed = timeCorrectable(game);

  const [start, setStart] = useState(seedStart);
  const [mode, setMode] = useState<DurationMode>("total");
  const [total, setTotal] = useState(seedTotal);
  const [lengths, setLengths] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Opened on what was recorded: only what is put right over it is kept.
  const draft = useFormDraft({
    form: `correct-time.${game.id}`,
    fields: TIME_CORRECTION_FIELDS,
    value: { start, mode, total, lengths },
    onResume: resumed => {
      setStart(resumed.start);
      setMode(resumed.mode);
      setTotal(resumed.total);
      setLengths(resumed.lengths);
    },
  });

  const startAt = start === "" ? null : new Date(start);
  const startValid =
    startAt !== null &&
    !Number.isNaN(startAt.getTime()) &&
    startAt.getTime() <= Date.now();
  const redated = start !== seedStart;

  const correction = timed ? readCorrection() : null;
  // Null when nothing about the length changes.
  const retime =
    correction !== null &&
    correction !== "invalid" &&
    (correction.turns.length > 0 || correction.phases.length > 0)
      ? correction
      : null;

  const canSave =
    !busy &&
    startValid &&
    correction !== "invalid" &&
    (redated || retime !== null);

  // The longest turn is where a turn left running hides: marked, so it is the
  // first one the eye lands on.
  const longest = game.turns.reduce((max, t) => Math.max(max, t.durationS), 0);

  function readCorrection(): Correction | "invalid" {
    if (mode === "total") {
      // Left as recorded, the total corrects nothing — even a party whose
      // clock read 0:00, which only its date may then be moved for.
      if (total === seedTotal) {
        return { turns: [], phases: [] };
      }

      const seconds = parseClock(total);

      return seconds === null || seconds === 0
        ? "invalid"
        : correctTotal(game, seconds);
    }

    const typed = new Map<GameTurnId, number>();

    for (const [id, text] of Object.entries(lengths)) {
      const seconds = parseClock(text);

      if (seconds === null) {
        return "invalid";
      }

      typed.set(id as GameTurnId, seconds);
    }

    return correctTurns(game, typed);
  }

  function nameOf(playerId: string | null): string {
    if (playerId === null) {
      return "Toute la table";
    }

    return game.players.find(p => p.playerId === playerId)?.player.name ?? "—";
  }

  async function save() {
    if (!canSave || startAt === null) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const repository = getGameRepository();

      // One call, one transaction: all of it lands, or none.
      await repository.correctTime(game.id, {
        turns: retime?.turns ?? [],
        phases: retime?.phases ?? [],
        dates: redated ? shiftedDates(game, startAt) : null,
      });

      draft.forget();
      onSaved();
    } catch (cause) {
      reportError(cause, "time-correction");
      setError("Impossible d'enregistrer la correction.");
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="time-correction"
      className="flex flex-col gap-5 p-4 text-left"
    >
      <h3 className="text-base font-semibold">Corriger la date ou la durée</h3>

      <DraftNotice draft={draft} />

      <div className="flex flex-col gap-1">
        <label className="flex items-center justify-between gap-2 text-sm">
          <span>Début de la partie</span>
          <input
            type="datetime-local"
            value={start}
            max={localInputOf(new Date().toISOString())}
            onChange={e => setStart(e.target.value)}
            className={INPUT}
          />
        </label>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          La fin suit : la durée ne change pas.
        </p>
      </div>

      {timed ? (
        <div className="flex flex-col gap-3">
          <OptionPicker
            variant="segmented"
            label="Durée"
            options={MODES}
            value={mode}
            onChange={setMode}
          />

          {mode === "total" ? (
            <div className="flex flex-col gap-1">
              <label className="flex items-center justify-between gap-2 text-sm">
                <span>Temps de jeu</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={total}
                  onChange={e => setTotal(e.target.value)}
                  aria-invalid={correction === "invalid"}
                  className={`${INPUT} w-28 text-right tabular-nums`}
                />
              </label>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Enregistré : {formatDuration(playTime)}. Chaque tour est ajusté
                dans les mêmes proportions.
              </p>
            </div>
          ) : (
            <ul className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">
              {game.turns.map(t => (
                <li
                  key={t.id}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm ${
                    t.durationS === longest ? "bg-amber-500/15 font-medium" : ""
                  }`}
                >
                  <span>
                    {placeOf(t)} · {nameOf(t.playerId)}
                    {t.durationS === longest ? (
                      <span className="ms-1 text-xs text-amber-700 dark:text-amber-400">
                        le plus long
                      </span>
                    ) : null}
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`Durée : ${placeOf(t)} · ${nameOf(t.playerId)}`}
                    value={lengths[t.id] ?? formatDuration(t.durationS)}
                    onChange={e =>
                      setLengths(l => ({ ...l, [t.id]: e.target.value }))
                    }
                    aria-invalid={
                      lengths[t.id] !== undefined &&
                      parseClock(lengths[t.id] ?? "") === null
                    }
                    className={`${INPUT} w-24 text-right tabular-nums`}
                  />
                </li>
              ))}
            </ul>
          )}

          {correction === "invalid" ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              Durée attendue sous la forme m:ss ou h:mm:ss.
            </p>
          ) : null}
        </div>
      ) : null}

      <ErrorText message={error} />

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canSave}
          onClick={save}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          Enregistrer la correction
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            draft.forget();
            onCancel();
          }}
          className="rounded-lg border border-black/15 px-4 py-2 text-sm transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
        >
          Annuler
        </button>
      </div>
    </section>
  );
}
