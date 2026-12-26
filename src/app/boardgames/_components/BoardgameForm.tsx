"use client";

import {
  type ClipboardEvent,
  type FormEvent,
  type RefObject,
  useRef,
  useState,
} from "react";
import { ErrorText } from "@/components/ErrorText";
import { Field } from "@/components/Field";
import { InfoTip } from "@/components/InfoTip";
import { ChevronRightIcon, PencilIcon, UploadIcon } from "@/components/icons";
import {
  BOARD_GENERATORS,
  type BoardGeneratorId,
  type Boardgame,
  type BoardgameId,
  type BoardgameKind,
  type CategoryDef,
  type NewBoardgame,
  type ScoreSheetItem,
  type ScoringSpec,
  type TieBreakRule,
  type TurnMode,
  type WinCondition,
} from "@/lib/domain";
import { newEditorKey } from "@/lib/game/editor-key";
import {
  roundLimitsFromInputs,
  roundLimitTables,
} from "@/lib/game/round-limit";
import { sheetCategories } from "@/lib/game/scoring";
import { preserveUneditedScoring } from "@/lib/game/scoring-preserve";
import { seatOrderMatters } from "@/lib/game/seat-stats";
import { withTeamNote } from "@/lib/game/team-mode";
import {
  cleanTieBreakRules,
  tieBreakLineError,
} from "@/lib/game/tie-break-rules";
import { useCategoryUsage } from "@/lib/hooks/use-category-usage";
import { RoundLimitByPlayersField } from "./RoundLimitByPlayersField";
import { ScoreSheetEditor } from "./ScoreSheetEditor";
import {
  newTeamFormat,
  type TeamFormatInput,
  TeamFormatsField,
  teamFormatsError,
} from "./TeamFormatsField";
import { TieBreakEditor } from "./TieBreakEditor";

interface FormState {
  name: string;
  minPlayers: string;
  maxPlayers: string;
  recMinPlayers: string;
  recMaxPlayers: string;
  avgDurationMin: string;
  // Fixed number of rounds after which the game ends (empty = open-ended).
  roundLimit: string;
  // Tours for a given number of players, where they differ (empty = roundLimit).
  roundLimitByPlayers: Record<number, string>;
  // Played in teams too; the formats the box allows, as typed.
  teamPlay: boolean;
  teamFormats: TeamFormatInput[];
  tags: string;
  // Sequential turns, or everyone-plays-at-once (Splito).
  turnMode: TurnMode;
  // Whether the app runs a clock on the turns (off for Papayoo, Odin).
  timed: boolean;
  // Whether a finished party offers to deal the next one (on for Papayoo).
  chainable: boolean;
  kind: BoardgameKind;
  // Break the stats down by turn order (first / middle / last to play).
  trackSeatStats: boolean;
  // The game can stop mid-lap, so players don't all get the same turn count.
  turnCountVaries: boolean;
  // The generator that draws this game's board ("" = played on no such board).
  boardGenerator: BoardGeneratorId | "";
  // Dice tracking (e.g. Catan's 2×d6): when on, `diceCount` × d`diceSides`.
  diceTracked: boolean;
  diceCount: string;
  diceSides: string;
  scored: boolean;
  scoreTiming: "final" | "live";
  // "total" = one number per player; "categories" = a per-category scoresheet
  // (edited via ScoreSheetEditor); "pairs" = piles shared between neighbours,
  // multiplied (Splito) — nothing to author, the rule is the same everywhere.
  entry: "total" | "categories" | "pairs";
  winKind: WinCondition["type"];
  /** The game stops as soon as a score reaches a target (Catan, Odin). */
  stopsAtTarget: boolean;
  /** The config field holding that target, when there is one. */
  stopField: string;
  /** The lap is played out before the game stops (Splendor). */
  stopAtRoundEnd: boolean;
  allowNegative: boolean;
}

const EMPTY: FormState = {
  name: "",
  minPlayers: "",
  maxPlayers: "",
  recMinPlayers: "",
  recMaxPlayers: "",
  avgDurationMin: "",
  roundLimit: "",
  roundLimitByPlayers: {},
  teamPlay: false,
  teamFormats: [],
  tags: "",
  turnMode: "sequential",
  timed: true,
  chainable: false,
  kind: "competitive",
  trackSeatStats: false,
  turnCountVaries: false,
  boardGenerator: "",
  diceTracked: false,
  diceCount: "",
  diceSides: "",
  scored: false,
  scoreTiming: "final",
  entry: "total",
  winKind: "highest",
  stopsAtTarget: false,
  stopField: "",
  stopAtRoundEnd: false,
  allowNegative: false,
};

/** The form's first state: the boardgame being edited, or a blank one. */
function formStateOf(initial: Boardgame | null): FormState {
  if (initial === null) {
    return EMPTY;
  }

  return fromBoardgame(initial);
}

/** The saved logo shown untouched, until the user starts replacing it. */
function keptLogoOf(
  initial: Boardgame | null,
  logoEditing: boolean,
): string | null {
  if (logoEditing) {
    return null;
  }

  return initial?.logoUrl ?? null;
}

function fromBoardgame(b: Boardgame): FormState {
  const s = b.scoring;

  return {
    name: b.name,
    minPlayers: b.minPlayers?.toString() ?? "",
    maxPlayers: b.maxPlayers?.toString() ?? "",
    recMinPlayers: b.recMinPlayers?.toString() ?? "",
    recMaxPlayers: b.recMaxPlayers?.toString() ?? "",
    avgDurationMin: b.avgDurationMin?.toString() ?? "",
    roundLimit: b.roundLimit?.toString() ?? "",
    roundLimitByPlayers: Object.fromEntries(
      Object.entries(b.roundLimitByPlayers).map(([n, limit]) => [
        Number(n),
        String(limit),
      ]),
    ),
    teamPlay: b.teamFormats !== null,
    teamFormats: (b.teamFormats ?? []).map(f => ({
      id: newEditorKey(),
      players: String(f.players),
      teams: String(f.teams),
      alternateSeats: f.alternateSeats,
    })),
    tags: b.tags.join(", "),
    turnMode: b.turnMode,
    timed: b.timed,
    chainable: b.chainable,
    kind: b.kind,
    trackSeatStats: b.trackSeatStats,
    turnCountVaries: b.turnCountVaries,
    boardGenerator: b.boardGenerator ?? "",
    diceTracked: b.dice !== null,
    diceCount: b.dice?.count?.toString() ?? "",
    diceSides: b.dice?.sides?.toString() ?? "",
    scored: s !== null,
    scoreTiming: s?.timing ?? "final",
    entry: s?.entry ?? "total",
    winKind: s?.winCondition.type ?? "highest",
    stopsAtTarget: Boolean(s?.stopCondition),
    stopField: s?.stopCondition?.field ?? "",
    stopAtRoundEnd: s?.stopCondition?.timing === "roundEnd",
    allowNegative: s?.allowNegative ?? false,
  };
}

/** The item with its team note trimmed: a blank note leaves no key. */
function withTrimmedNote<T extends { teamNote?: string }>(item: T): T {
  return withTeamNote(item, item.teamNote?.trim() ?? "");
}

/**
 * Trims labels and drops the leftovers of editing: fields with no label, and
 * sections with no label or no usable fields. Keeps every field's key, colours
 * and a section's ranking bonus intact.
 */
function cleanSheet(sheet: ScoreSheetItem[]): ScoreSheetItem[] {
  const clean: ScoreSheetItem[] = [];

  for (const item of sheet) {
    if ("categories" in item) {
      const categories = item.categories
        .map(c => withTrimmedNote({ ...c, label: c.label.trim() }))
        .filter(c => c.label !== "");

      if (item.label.trim() !== "" && categories.length > 0) {
        clean.push(
          withTrimmedNote({ ...item, label: item.label.trim(), categories }),
        );
      }
    } else if (item.label.trim() !== "") {
      clean.push(withTrimmedNote({ ...item, label: item.label.trim() }));
    }
  }

  return clean;
}

/**
 * Builds the scoring spec from the form's fields and the edited category sheet,
 * keeping whatever the form has no field for (`previous`) — see
 * {@link preserveUneditedScoring}.
 */
function formToScoring(
  form: FormState,
  sheet: ScoreSheetItem[],
  rules: TieBreakRule[],
  previous: ScoringSpec | null,
): ScoringSpec | null {
  if (!form.scored) {
    return null;
  }

  const categories = form.entry === "categories";

  return preserveUneditedScoring(
    built(form, categories, sheet, rules),
    previous,
  );
}

/** The spec exactly as the form's own fields describe it. */
function built(
  form: FormState,
  categories: boolean,
  sheet: ScoreSheetItem[],
  rules: TieBreakRule[],
): ScoringSpec {
  const lines = categories ? cleanSheet(sheet) : [];
  // A rule ranking on a line of the sheet only keeps a line the sheet still has.
  const tieBreak = cleanTieBreakRules(
    rules,
    sheetCategories(lines).map(line => line.key),
  );

  return {
    timing: form.scoreTiming,
    entry: form.entry,
    stopCondition: form.stopsAtTarget
      ? {
          type: "scoreTarget",
          field: form.stopField.trim() || "pointsToWin",
          timing: form.stopAtRoundEnd ? "roundEnd" : "immediate",
        }
      : null,
    winCondition: { type: form.winKind },
    allowNegative: form.allowNegative,
    ...(categories ? { sheet: lines } : {}),
    // Left out rather than emptied: an absent key is how the rest of the app
    // reads « this rulebook separates nobody », and it is what a game whose
    // last rule was just deleted has to go back to.
    ...(tieBreak.length > 0 ? { tieBreak } : {}),
  };
}

const toNum = (s: string): number | null => {
  const t = s.trim();
  if (t === "") {
    return null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** The tables a tour count can be typed for — see `roundLimitTables`. */
function tablesOf(form: FormState): number[] {
  return roundLimitTables(
    toNum(form.minPlayers),
    toNum(form.maxPlayers),
    Object.keys(form.roundLimitByPlayers).map(Number),
  );
}

function toInput(
  form: FormState,
  logoUrl: string | null,
  scoring: ScoringSpec | null,
): NewBoardgame {
  return {
    name: form.name.trim(),
    logoUrl,
    minPlayers: toNum(form.minPlayers),
    maxPlayers: toNum(form.maxPlayers),
    roundLimit: toNum(form.roundLimit),
    roundLimitByPlayers: roundLimitsFromInputs(form.roundLimitByPlayers),
    recMinPlayers: toNum(form.recMinPlayers),
    recMaxPlayers: toNum(form.recMaxPlayers),
    avgDurationMin: toNum(form.avgDurationMin),
    teamFormats:
      form.teamPlay && form.teamFormats.length > 0
        ? form.teamFormats.map(f => ({
            players: Number(f.players),
            teams: Number(f.teams),
            alternateSeats: f.alternateSeats,
          }))
        : null,
    tags: form.tags
      .split(",")
      .map(t => t.trim())
      .filter(Boolean),
    turnMode: form.turnMode,
    timed: form.timed,
    chainable: form.chainable,
    kind: form.kind,
    // Switching a game to "everybody at once" must also clear a seat-order
    // tracking left on from before, or the stats would keep a table nothing
    // can fill.
    trackSeatStats: seatOrderMatters(form.turnMode) && form.trackSeatStats,
    turnCountVaries: form.turnCountVaries,
    boardGenerator: form.boardGenerator === "" ? null : form.boardGenerator,
    dice: form.diceTracked
      ? {
          count: toNum(form.diceCount) ?? 2,
          sides: toNum(form.diceSides) ?? 6,
        }
      : null,
    scoring,
  };
}

const field =
  "rounded-lg border border-black/15 bg-white px-3 py-2 outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900";

/**
 * What stops the game, asked apart from who wins it. The two line up on their
 * own most of the time — reach 10 points at Catan and you are both the one who
 * ended it and the highest — so the target is a switch, and the direction stays
 * the « Condition de victoire » select next to it.
 */
function StopConditionFields({
  form,
  setForm,
}: Readonly<{
  form: FormState;
  setForm: (next: FormState) => void;
}>) {
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.stopsAtTarget}
          onChange={e => setForm({ ...form, stopsAtTarget: e.target.checked })}
        />
        La partie s&apos;arrête à un objectif de points
        <InfoTip label="Objectif de points">
          <p>
            La partie s&apos;arrête dès qu&apos;un joueur atteint le nombre de
            points visé (Catan&nbsp;: 10, Odin&nbsp;: 15).
          </p>
          <p>
            C&apos;est la fin de la partie, pas la victoire&nbsp;: celle-ci
            revient au total le plus grand ou le plus petit, selon la condition
            de victoire ci-dessus.
          </p>
        </InfoTip>
      </label>

      {form.stopsAtTarget ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.stopAtRoundEnd}
            onChange={e =>
              setForm({ ...form, stopAtRoundEnd: e.target.checked })
            }
          />
          Le tour de table est terminé avant l&apos;arrêt
          <InfoTip label="Fin du tour de table">
            <p>
              La partie ne s&apos;arrête pas à l&apos;instant où l&apos;objectif
              est atteint&nbsp;: le tour de table est achevé, pour que tout le
              monde ait joué le même nombre de fois et que les joueurs suivants
              puissent encore répondre (Splendor).
            </p>
            <p>
              Si c&apos;est le dernier joueur du tour qui atteint
              l&apos;objectif, la partie s&apos;arrête aussitôt&nbsp;: il ne
              reste personne pour jouer.
            </p>
          </InfoTip>
        </label>
      ) : null}

      {form.stopsAtTarget ? (
        <Field
          label="Champ de configuration de l'objectif"
          tipLabel="À quoi sert le champ d'objectif"
          tip={
            <>
              <p>
                Clé du champ de configuration qui fixe le nombre de points à
                atteindre (par défaut&nbsp;: pointsToWin).
              </p>
              <p>Sa valeur est réglable par partie dans la configuration.</p>
            </>
          }
        >
          {id => (
            <input
              id={id}
              value={form.stopField}
              onChange={e => setForm({ ...form, stopField: e.target.value })}
              placeholder="pointsToWin"
              className={field}
            />
          )}
        </Field>
      ) : null}
    </>
  );
}

type LogoSource = "file" | "url" | "paste";

/** Image MIME types accepted everywhere a logo can come in (file/paste). */
const LOGO_MIME = new Set(["image/png", "image/jpeg"]);

const isPng = (b: Uint8Array): boolean =>
  b.length >= 4 &&
  b[0] === 0x89 &&
  b[1] === 0x50 &&
  b[2] === 0x4e &&
  b[3] === 0x47;

const isJpeg = (b: Uint8Array): boolean =>
  b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Resolves true if the browser can render the URL as an image (CORS-proof). */
function loadsAsImage(url: string): Promise<boolean> {
  return new Promise(resolve => {
    const img = new Image();
    const done = (ok: boolean) => {
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = url;
  });
}

/**
 * Validates a logo URL. The app is private (auth-gated), so the goal is "is this
 * a real PNG/JPEG image" for UX, not security. When the remote server allows
 * CORS we read the magic bytes and confirm PNG/JPEG exactly; otherwise we fall
 * back to a render test (the browser loads cross-origin images for display even
 * when it can't read their bytes).
 */
async function validateLogoUrl(
  url: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "URL invalide." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      reason: "L'URL doit commencer par http:// ou https://.",
    };
  }
  try {
    const res = await fetch(url);
    if (!res.ok) {
      return { ok: false, reason: "Image inaccessible." };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (isPng(bytes) || isJpeg(bytes)) {
      return { ok: true };
    }
    return { ok: false, reason: "Le fichier n'est pas un PNG ou un JPEG." };
  } catch {
    // CORS or network error: confirm at least that it renders as an image.
    return (await loadsAsImage(url))
      ? { ok: true }
      : { ok: false, reason: "Image inaccessible ou format non supporté." };
  }
}

/**
 * The logo to save: the one already shown, unless a link is being typed — then
 * that link, checked again (none when the field was emptied).
 */
async function resolveLogo(
  current: string | null,
  typingUrl: boolean,
  typed: string,
): Promise<{ ok: true; url: string | null } | { ok: false; reason: string }> {
  if (!typingUrl) {
    return { ok: true, url: current };
  }

  const url = typed.trim();
  if (url === "") {
    return { ok: true, url: null };
  }

  const result = await validateLogoUrl(url);

  return result.ok ? { ok: true, url } : { ok: false, reason: result.reason };
}

/**
 * What stops the form from being saved, or null: the team formats, then a
 * tie-break rule ranking on a line the sheet does not have — only on a scored
 * game, the only kind that keeps its rules.
 */
function submitError(
  form: FormState,
  rules: readonly TieBreakRule[],
  lines: readonly CategoryDef[] | undefined,
): string | null {
  const teamError = teamPlayError(form);

  if (teamError !== null || !form.scored) {
    return teamError;
  }

  return tieBreakLineError(
    rules,
    (lines ?? []).map(line => line.key),
  );
}

/**
 * The sheet's lines as they will be saved (an unnamed one is not) — what a
 * tie-break rule may rank on — or undefined for a game not scored by categories.
 */
function savedLines(
  form: FormState,
  sheet: ScoreSheetItem[],
): CategoryDef[] | undefined {
  if (form.entry !== "categories") {
    return undefined;
  }

  return sheetCategories(cleanSheet(sheet));
}

/** What stops the team formats from being saved, when the game is played in teams. */
function teamPlayError(form: FormState): string | null {
  if (!form.teamPlay) {
    return null;
  }

  return teamFormatsError(form.teamFormats);
}

/**
 * The add / edit boardgame form. Descriptive fields first (name, players,
 * duration, tags, logo), the scoring block last. `initial` null = creation.
 * `onSubmit` receives the built input and the id being edited (or null).
 */
export function BoardgameForm({
  initial,
  onSubmit,
  onCancel,
  uploadLogo,
  saved = false,
}: Readonly<{
  initial: Boardgame | null;
  onSubmit: (
    input: NewBoardgame,
    editingId: BoardgameId | null,
  ) => Promise<void>;
  onCancel: () => void;
  uploadLogo: (file: File) => Promise<string>;
  /** When true, shows a transient "Enregistré" next to the submit button. */
  saved?: boolean;
}>) {
  const editing = initial !== null;
  const [form, setForm] = useState<FormState>(() => formStateOf(initial));
  const [sheet, setSheet] = useState<ScoreSheetItem[]>(
    initial?.scoring?.sheet ?? [],
  );
  const [tieBreak, setTieBreak] = useState<TieBreakRule[]>(
    initial?.scoring?.tieBreak ?? [],
  );
  const [logoUrl, setLogoUrl] = useState<string | null>(
    initial?.logoUrl ?? null,
  );
  // What each category key already carries in recorded games, so dropping a
  // line from the sheet can say what it would bury.
  const categoryUsage = useCategoryUsage(initial?.id ?? null);
  const [logoSource, setLogoSource] = useState<LogoSource>("file");
  const [logoUrlInput, setLogoUrlInput] = useState("");
  // An existing logo is shown as a preview and left untouched unless the user
  // clicks "modifier". We must NOT load it into the URL picker by default:
  // re-validating a Storage URL as a plain link fails (CORS) and blocks saving.
  const [logoEditing, setLogoEditing] = useState(initial?.logoUrl == null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [checkingUrl, setCheckingUrl] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const seatOrder = seatOrderMatters(form.turnMode);
  const keptLogo = keptLogoOf(initial, logoEditing);
  const sheetLines = savedLines(form, sheet);

  // Uploads any logo image (picked file or pasted from the clipboard) to Storage
  // and previews it. `label` is what the UI shows as the chosen source.
  async function uploadFile(file: File, label: string) {
    setFileName(label);
    setUploading(true);
    setFormError(null);
    try {
      setLogoUrl(await uploadLogo(file));
    } catch {
      setFormError("Envoi du logo impossible.");
    } finally {
      setUploading(false);
    }
  }

  function handleLogo(event: FormEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) {
      return;
    }

    uploadFile(file, file.name);
  }

  // Reveal the logo picker (a fresh one) to replace the existing logo.
  function startEditLogo() {
    setLogoEditing(true);
    setLogoSource("file");
    setLogoUrl(null);
    setLogoUrlInput("");
    setFileName(null);
    setFormError(null);
    if (fileRef.current) {
      fileRef.current.value = "";
    }
  }

  // Cancel a logo change and keep the one already saved.
  function cancelEditLogo() {
    setLogoEditing(false);
    setLogoSource("file");
    setLogoUrl(initial?.logoUrl ?? null);
    setFormError(null);
  }

  function switchSource(next: LogoSource) {
    setLogoSource(next);
    setFormError(null);
    if (next !== "url") {
      // Leaving URL mode (to file or paste): drop any URL preview/input.
      setLogoUrl(null);
      setLogoUrlInput("");
      setFileName(null);
      if (fileRef.current) {
        fileRef.current.value = "";
      }
    }
  }

  // Validates the pasted URL and, if valid, uses it as the logo (live preview).
  async function checkLogoUrl() {
    const url = logoUrlInput.trim();
    if (url === "") {
      setLogoUrl(null);
      setFormError(null);
      return;
    }
    setCheckingUrl(true);
    setFormError(null);
    const result = await validateLogoUrl(url);
    if (result.ok) {
      setLogoUrl(url);
    } else {
      setLogoUrl(null);
      setFormError(result.reason);
    }
    setCheckingUrl(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (form.name.trim() === "") {
      return;
    }
    const invalid = submitError(form, tieBreak, sheetLines);

    if (invalid) {
      setFormError(invalid);
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      // Resolve the logo. An untouched existing logo keeps its value as-is (no
      // re-validation — its Storage URL isn't a plain fetchable link). While
      // editing in URL mode, (re)validate the pasted link before saving.
      const logo = await resolveLogo(
        logoUrl,
        logoEditing && logoSource === "url",
        logoUrlInput,
      );
      if (!logo.ok) {
        setFormError(logo.reason);
        setSubmitting(false);

        return;
      }

      // On create the parent navigates away; on edit it stays, so re-enable the
      // button for further tweaks.
      const scoring = formToScoring(
        form,
        sheet,
        tieBreak,
        initial?.scoring ?? null,
      );
      await onSubmit(toInput(form, logo.url, scoring), initial?.id ?? null);
      setSubmitting(false);
    } catch {
      setFormError(
        editing ? "Modification impossible." : "Ajout impossible. Réessaie.",
      );
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-xl border border-black/10 p-4 dark:border-white/10"
    >
      <input
        value={form.name}
        onChange={e => setForm({ ...form, name: e.target.value })}
        placeholder="Nom du jeu"
        aria-label="Nom du jeu"
        maxLength={80}
        className={field}
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>Joueurs min</span>
          <input
            type="number"
            min={1}
            value={form.minPlayers}
            onChange={e => setForm({ ...form, minPlayers: e.target.value })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>Joueurs max</span>
          <input
            type="number"
            min={1}
            value={form.maxPlayers}
            onChange={e => setForm({ ...form, maxPlayers: e.target.value })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>Conseillé min</span>
          <input
            type="number"
            min={1}
            value={form.recMinPlayers}
            onChange={e => setForm({ ...form, recMinPlayers: e.target.value })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>Conseillé max</span>
          <input
            type="number"
            min={1}
            value={form.recMaxPlayers}
            onChange={e => setForm({ ...form, recMaxPlayers: e.target.value })}
            className={field}
          />
        </label>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>Durée moyenne (min)</span>
          <input
            type="number"
            min={0}
            value={form.avgDurationMin}
            onChange={e => setForm({ ...form, avgDurationMin: e.target.value })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          <span>Tags (séparés par des virgules)</span>
          <input
            value={form.tags}
            onChange={e => setForm({ ...form, tags: e.target.value })}
            placeholder="famille, stratégie"
            className={field}
          />
        </label>
      </div>

      {/* Everything about the turns, in one place: who plays when, how many
          tours, and what the play screen measures of them. */}
      <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border border-black/10 p-3 dark:border-white/10">
        <legend className="px-1 text-xs text-zinc-500">Tours</legend>
        <Field
          label="Mode de jeu"
          tipLabel="Chacun son tour ou tous ensemble"
          tip={
            <>
              <p>
                <strong>Chacun son tour</strong>&nbsp;: les joueurs jouent
                l&apos;un après l&apos;autre. L&apos;écran de partie suit à qui
                c&apos;est le tour et fait tourner le premier joueur.
              </p>
              <p>
                <strong>
                  Tout le monde joue en même temps (Splito)&nbsp;:
                </strong>{" "}
                un seul tour partagé, sans rotation joueur par joueur. Les
                statistiques selon l&apos;ordre de jeu n&apos;ont alors plus de
                sens et disparaissent.
              </p>
            </>
          }
        >
          {id => (
            <select
              id={id}
              value={form.turnMode}
              onChange={e =>
                setForm({ ...form, turnMode: e.target.value as TurnMode })
              }
              className={field}
            >
              <option value="sequential">Chacun son tour</option>
              <option value="simultaneous">
                Tout le monde joue en même temps
              </option>
            </select>
          )}
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs text-zinc-500">
            <span>Nombre de tours (vide = illimité)</span>
            <input
              type="number"
              min={1}
              value={form.roundLimit}
              onChange={e => setForm({ ...form, roundLimit: e.target.value })}
              className={field}
            />
          </label>
          {tablesOf(form).length > 0 ? (
            <RoundLimitByPlayersField
              tables={tablesOf(form)}
              values={form.roundLimitByPlayers}
              fallback={form.roundLimit}
              fieldClass={field}
              onChange={(n, value) =>
                setForm({
                  ...form,
                  roundLimitByPlayers: {
                    ...form.roundLimitByPlayers,
                    [n]: value,
                  },
                })
              }
            />
          ) : null}
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.teamPlay}
            onChange={e =>
              setForm({
                ...form,
                teamPlay: e.target.checked,
                teamFormats:
                  e.target.checked && form.teamFormats.length === 0
                    ? [newTeamFormat()]
                    : form.teamFormats,
              })
            }
          />
          <span>Se joue aussi par équipes</span>
        </label>
        {form.teamPlay ? (
          <TeamFormatsField
            formats={form.teamFormats}
            fieldClass={field}
            onChange={teamFormats => setForm({ ...form, teamFormats })}
          />
        ) : null}

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.timed}
            onChange={e => setForm({ ...form, timed: e.target.checked })}
          />
          Chronométrer les tours
          <InfoTip label="Chronométrage des tours">
            <p>
              Coché (défaut)&nbsp;: l&apos;écran de partie affiche le chrono du
              tour en cours et enregistre chaque tour, ce qui alimente les temps
              par joueur et par tour dans les statistiques.
            </p>
            <p>
              Décoché&nbsp;: pas de bloc de jeu, aucun tour enregistré. Pour les
              jeux où un tour passe trop vite pour valoir la peine d&apos;être
              mesuré (Papayoo) ou dont la table décide seule quand on avance
              (Odin).
            </p>
            <p>
              Les statistiques par tour disparaissent alors du jeu, au lieu de
              s&apos;afficher à zéro.
            </p>
          </InfoTip>
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.turnCountVaries}
            onChange={e =>
              setForm({ ...form, turnCountVaries: e.target.checked })
            }
          />
          La partie peut s&apos;arrêter en plein tour de table
          <InfoTip label="À quoi sert « s'arrêter en plein tour de table »">
            <p>
              Pour les jeux dont la fin se déclenche au hasard (Forêt Mixte
              s&apos;arrête dès la 3<sup>e</sup>&nbsp;carte hiver)&nbsp;: les
              joueurs placés après n&apos;ont pas joué leur dernier tour.
            </p>
            <p>
              Ajoute au récap de fin de partie les{" "}
              <strong>points par tour de chacun</strong>, et signale ceux
              qu&apos;un tour de plus aurait fait passer devant.
            </p>
            <p>
              Purement indicatif&nbsp;: sans effet sur le vainqueur ni sur le
              classement.
            </p>
          </InfoTip>
        </label>

        {/* Nobody plays first when everybody plays at once — the option would
            only offer a table of empty columns. */}
        {seatOrder ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.trackSeatStats}
              onChange={e =>
                setForm({ ...form, trackSeatStats: e.target.checked })
              }
            />
            Suivre les statistiques selon l&apos;ordre de jeu
            <InfoTip label="À quoi sert le suivi selon l'ordre de jeu">
              <p>
                Active un tableau de stats{" "}
                <strong>Premier / Intermédiaire / Dernier</strong>&nbsp;à jouer,
                pour les jeux où l&apos;ordre de jeu influence l&apos;issue
                (Catan).
              </p>
              <p>Sans effet sur le déroulé d&apos;une partie.</p>
            </InfoTip>
          </label>
        ) : null}
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.chainable}
          onChange={e => setForm({ ...form, chainable: e.target.checked })}
        />
        Enchaîner les parties
        <InfoTip label="Enchaînement des parties">
          <p>
            Coché&nbsp;: l&apos;écran de fin de partie propose «&nbsp;Enchaîner
            une nouvelle partie&nbsp;», qui rouvre la même partie —&nbsp;mêmes
            joueurs, mêmes places, même configuration&nbsp;— sans repasser par
            le tunnel de création. Les parties enchaînées comptent pour la même
            soirée.
          </p>
          <p>
            Décoché (défaut)&nbsp;: la fin de partie ramène aux parties. Pour
            tout jeu qui dure assez longtemps pour valoir le détour par le
            tunnel, ne serait-ce que pour changer les places.
          </p>
          <p>
            À cocher pour les jeux dont une partie est une donne&nbsp;: à
            Papayoo, refaire le tunnel entre deux donnes prend plus longtemps
            que la donne elle-même.
          </p>
        </InfoTip>
      </label>

      <Field
        label="Type de jeu"
        tipLabel="Compétitif, coopératif ou hybride"
        tip={
          <>
            <p>
              <strong>Compétitif</strong>&nbsp;: un vainqueur est désigné à la
              fin, au score ou à la main.
            </p>
            <p>
              <strong>Coopératif</strong>&nbsp;: la table gagne ou perd
              ensemble. La fin de partie demande un résultat commun, sans
              vainqueur ni classement individuels.
            </p>
            <p>
              <strong>Hybride</strong>&nbsp;: se déroule comme un jeu
              compétitif&nbsp;; le libellé ne sert qu&apos;à décrire le jeu.
            </p>
          </>
        }
      >
        {id => (
          <select
            id={id}
            value={form.kind}
            onChange={e =>
              setForm({ ...form, kind: e.target.value as BoardgameKind })
            }
            className={field}
          >
            <option value="competitive">Compétitif</option>
            <option value="cooperative">Coopératif</option>
            <option value="hybrid">Hybride</option>
          </select>
        )}
      </Field>

      <Field
        label="Générateur de plateau"
        tipLabel="À quoi sert un générateur"
        tip={
          <>
            <p>
              <strong>Aucun</strong>&nbsp;: rien de plus à la création
              d&apos;une partie, la table installe son plateau elle-même.
            </p>
            <p>
              Un générateur — nommé d&apos;après le jeu qu&apos;il dessine —
              ajoute une étape en fin de création&nbsp;: le plateau est tiré au
              sort avant de lancer, en tenant compte des extensions actives.
            </p>
          </>
        }
      >
        {id => (
          <select
            id={id}
            value={form.boardGenerator}
            onChange={e =>
              setForm({
                ...form,
                boardGenerator: e.target.value as BoardGeneratorId | "",
              })
            }
            className={field}
          >
            <option value="">Aucun</option>
            {BOARD_GENERATORS.map(g => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </Field>

      <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-black/10 p-3 dark:border-white/10">
        <legend className="px-1 text-xs text-zinc-500">Dés</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.diceTracked}
            onChange={e => setForm({ ...form, diceTracked: e.target.checked })}
          />
          <span>Suivre les lancers de dés</span>
        </label>
        {form.diceTracked ? (
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              <span>Nombre de dés</span>
              <input
                type="number"
                min={1}
                value={form.diceCount}
                onChange={e => setForm({ ...form, diceCount: e.target.value })}
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              <span>Faces par dé</span>
              <input
                type="number"
                min={2}
                value={form.diceSides}
                onChange={e => setForm({ ...form, diceSides: e.target.value })}
                className={field}
              />
            </label>
          </div>
        ) : null}
      </fieldset>

      {keptLogo ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-zinc-500">Logo</span>
          <div className="flex items-center gap-2">
            {/* biome-ignore lint/performance/noImgElement: arbitrary Storage URLs, no next/image loader configured yet */}
            <img
              src={keptLogo}
              alt="Logo"
              className="h-12 w-12 shrink-0 rounded-lg object-cover"
            />
            <button
              type="button"
              onClick={startEditLogo}
              aria-label="Modifier le logo"
              title="Modifier le logo"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-black/15 text-zinc-500 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-white/15"
            >
              <PencilIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <LogoPicker
            logoUrl={logoUrl}
            logoSource={logoSource}
            logoUrlInput={logoUrlInput}
            fileName={fileName}
            uploading={uploading}
            checkingUrl={checkingUrl}
            fileRef={fileRef}
            onSwitchSource={switchSource}
            onPickFile={handleLogo}
            onUrlChange={setLogoUrlInput}
            onUrlBlur={checkLogoUrl}
            onPasteImage={file => uploadFile(file, "Image collée")}
            onPasteError={setFormError}
          />
          {initial?.logoUrl ? (
            <button
              type="button"
              onClick={cancelEditLogo}
              className="self-start text-xs text-zinc-500 transition hover:underline"
            >
              Annuler la modification du logo
            </button>
          ) : null}
        </div>
      )}

      <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-black/10 p-3 dark:border-white/10">
        <legend className="px-1 text-xs text-zinc-500">Score</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.scored}
            onChange={e => setForm({ ...form, scored: e.target.checked })}
          />
          <span>Ce jeu se joue avec des points</span>
        </label>

        {form.scored ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Comptage"
                tipLabel="Quand les points sont comptés"
                tip={
                  <>
                    <p>
                      <strong>À la fin</strong> = on saisit les scores une fois
                      la partie terminée (Cascadia, Wingspan).
                    </p>
                    <p>
                      <strong>En direct</strong> = on suit le score pendant la
                      partie et la victoire se détecte automatiquement (Catan).
                    </p>
                  </>
                }
              >
                {id => (
                  <select
                    id={id}
                    value={form.scoreTiming}
                    onChange={e =>
                      setForm({
                        ...form,
                        scoreTiming: e.target.value as FormState["scoreTiming"],
                      })
                    }
                    className={field}
                  >
                    <option value="final">À la fin de la partie</option>
                    <option value="live">En direct (pendant la partie)</option>
                  </select>
                )}
              </Field>
              <Field
                label="Condition de victoire"
                tipLabel="Le plus ou le moins de points"
                tip={
                  <>
                    <p>
                      <strong>Le plus de points gagne</strong>&nbsp;: le plus
                      grand total l&apos;emporte (Catan, Cascadia).
                    </p>
                    <p>
                      <strong>Le moins de points gagne</strong>&nbsp;: le plus
                      petit total l&apos;emporte (Papayoo).
                    </p>
                    <p>
                      Ne dit que qui gagne, jamais quand la partie
                      s&apos;arrête&nbsp;: c&apos;est l&apos;objectif de points
                      ci-dessous, ou le nombre de tours, qui l&apos;arrête.
                    </p>
                  </>
                }
              >
                {id => (
                  <select
                    id={id}
                    value={form.winKind}
                    onChange={e =>
                      setForm({
                        ...form,
                        winKind: e.target.value as FormState["winKind"],
                      })
                    }
                    className={field}
                  >
                    <option value="highest">Le plus de points gagne</option>
                    <option value="lowest">Le moins de points gagne</option>
                  </select>
                )}
              </Field>
            </div>

            <Field
              label="Décompte des points"
              tipLabel="Total, catégories ou tas partagés"
              tip={
                <>
                  <p>
                    <strong>Un total par joueur</strong>&nbsp;: une seule case à
                    remplir par joueur.
                  </p>
                  <p>
                    <strong>Par catégories de points</strong>&nbsp;: une feuille
                    de score détaillée, dont le total est la somme. Elle
                    s&apos;écrit juste en dessous et alimente les statistiques
                    par catégorie.
                  </p>
                  <p>
                    <strong>Tas partagés entre voisins (Splito)</strong>&nbsp;:
                    les joueurs sont en cercle et chaque tas est partagé par
                    deux voisins. Le total d&apos;un joueur est le produit des
                    deux tas qui l&apos;encadrent.
                  </p>
                </>
              }
            >
              {id => (
                <select
                  id={id}
                  value={form.entry}
                  onChange={e =>
                    setForm({
                      ...form,
                      entry: e.target.value as FormState["entry"],
                    })
                  }
                  className={field}
                >
                  <option value="total">Un total par joueur</option>
                  <option value="categories">Par catégories de points</option>
                  <option value="pairs">Tas partagés entre voisins (×)</option>
                </select>
              )}
            </Field>

            <StopConditionFields form={form} setForm={setForm} />

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.allowNegative}
                onChange={e =>
                  setForm({ ...form, allowNegative: e.target.checked })
                }
              />
              Les scores peuvent être négatifs
              <InfoTip label="Scores négatifs">
                <p>Autorise un score en dessous de 0.</p>
                <p>
                  Décoché (défaut), le contrôle&nbsp;−/+ et la saisie sont
                  bloqués au plancher du jeu (Catan&nbsp;: 2).
                </p>
              </InfoTip>
            </label>

            {form.entry === "categories" ? (
              <details className="group flex flex-col gap-2">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-zinc-400">
                  <ChevronRightIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                  Détail des catégories
                </summary>
                <div className="mt-1">
                  <ScoreSheetEditor
                    value={sheet}
                    onChange={setSheet}
                    usage={categoryUsage}
                    teams={form.teamPlay}
                  />
                </div>
              </details>
            ) : null}

            <details className="group flex flex-col gap-2">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-zinc-400">
                <ChevronRightIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                Départage des égalités
                {tieBreak.length > 0 ? ` (${tieBreak.length})` : null}
                <InfoTip label="Ordre des règles de départage">
                  <p>
                    Les règles sont essayées de haut en bas, dans l&apos;ordre
                    de la liste.
                  </p>
                  <p>
                    Chacune écarte les joueurs qu&apos;elle départage&nbsp;: la
                    suivante ne s&apos;applique qu&apos;à ceux qui restent, et
                    dès qu&apos;il n&apos;en reste qu&apos;un il est vainqueur —
                    les règles d&apos;en dessous ne sont alors pas lues.
                  </p>
                  <p>
                    Les flèches ↑ ↓ changent cet ordre. Si la dernière règle
                    laisse plusieurs joueurs à égalité, la victoire est
                    partagée.
                  </p>
                </InfoTip>
              </summary>
              <div className="mt-1">
                <TieBreakEditor
                  value={tieBreak}
                  onChange={setTieBreak}
                  // The lines as they will be saved: an unnamed one is not.
                  lines={sheetLines}
                />
              </div>
            </details>
          </div>
        ) : null}
      </fieldset>

      <ErrorText message={formError} />

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={
            submitting || uploading || checkingUrl || form.name.trim() === ""
          }
          className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {editing ? "Enregistrer" : "Ajouter"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-black/10 px-4 py-2 transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
        >
          Annuler
        </button>
        {saved ? (
          <span // NOSONAR: accessibility is out of scope; no <output> here.
            role="status"
            className="flex items-center text-sm font-medium text-emerald-600 dark:text-emerald-400"
          >
            Enregistré ✓
          </span>
        ) : null}
      </div>
    </form>
  );
}

function LogoPicker({
  logoUrl,
  logoSource,
  logoUrlInput,
  fileName,
  uploading,
  checkingUrl,
  fileRef,
  onSwitchSource,
  onPickFile,
  onUrlChange,
  onUrlBlur,
  onPasteImage,
  onPasteError,
}: Readonly<{
  logoUrl: string | null;
  logoSource: LogoSource;
  logoUrlInput: string;
  fileName: string | null;
  uploading: boolean;
  checkingUrl: boolean;
  fileRef: RefObject<HTMLInputElement | null>;
  onSwitchSource: (next: LogoSource) => void;
  onPickFile: (event: FormEvent<HTMLInputElement>) => void;
  onUrlChange: (value: string) => void;
  onUrlBlur: () => void;
  onPasteImage: (file: File) => void;
  onPasteError: (message: string) => void;
}>) {
  // Pull an accepted image out of a paste event (Ctrl/Cmd+V into the drop zone).
  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const item = Array.from(event.clipboardData?.items ?? []).find(i =>
      LOGO_MIME.has(i.type),
    );

    if (!item) {
      onPasteError("Le presse-papier ne contient pas d'image PNG ou JPEG.");
      return;
    }

    const file = item.getAsFile();
    if (file) {
      onPasteImage(file);
    }
  }

  // Convenience for the click path: read the clipboard via the async API (needs
  // permission + a secure context). Falls back to the paste zone on failure.
  async function readClipboard() {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(t => LOGO_MIME.has(t));
        if (type) {
          const blob = await item.getType(type);
          const ext = type === "image/png" ? "png" : "jpg";
          onPasteImage(new File([blob], `collage.${ext}`, { type }));
          return;
        }
      }
      onPasteError("Aucune image dans le presse-papier.");
    } catch {
      onPasteError(
        "Accès au presse-papier refusé. Colle l'image (Ctrl/Cmd + V) dans la zone.",
      );
    }
  }

  const tab = (source: LogoSource, label: string) => (
    <button
      type="button"
      onClick={() => onSwitchSource(source)}
      aria-pressed={logoSource === source}
      className={`px-3 py-1 transition ${
        logoSource === source
          ? "bg-indigo-600 text-white"
          : "hover:bg-black/5 dark:hover:bg-white/5"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-500">Logo</span>
        <div className="flex overflow-hidden rounded-lg border border-black/15 text-xs dark:border-white/15">
          {tab("file", "Fichier")}
          {tab("url", "URL")}
          {tab("paste", "Coller")}
        </div>
      </div>
      <div className="flex items-center gap-3">
        {logoUrl ? (
          // biome-ignore lint/performance/noImgElement: arbitrary Storage URLs, no next/image loader configured yet
          <img
            src={logoUrl}
            alt="Logo"
            className="h-12 w-12 shrink-0 rounded-lg object-cover"
          />
        ) : null}
        {logoSource === "file" ? (
          <div className="flex min-w-0 items-center gap-2">
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-sm font-medium transition hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5">
              <UploadIcon />
              {fileName ? "Changer d'image" : "Choisir une image"}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg"
                onChange={onPickFile}
                className="sr-only"
              />
            </label>
            <span className="min-w-0 truncate text-xs text-zinc-500">
              {fileName ?? "PNG ou JPEG"}
            </span>
          </div>
        ) : null}

        {logoSource === "url" ? (
          <input
            type="url"
            inputMode="url"
            value={logoUrlInput}
            onChange={e => onUrlChange(e.target.value)}
            onBlur={onUrlBlur}
            placeholder="https://exemple.com/logo.png"
            aria-label="URL du logo (PNG ou JPEG)"
            className={`flex-1 ${field}`}
          />
        ) : null}

        {logoSource === "paste" ? (
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <textarea
              readOnly
              onPaste={handlePaste}
              aria-label="Zone de collage du logo"
              placeholder={
                fileName ?? "Clique ici puis colle une image (Ctrl/Cmd + V)"
              }
              rows={2}
              className={`flex-1 resize-none cursor-text text-sm ${field}`}
            />
            <button
              type="button"
              onClick={readClipboard}
              className="self-start text-xs text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Coller depuis le presse-papier
            </button>
          </div>
        ) : null}
        {uploading || checkingUrl ? (
          <span className="text-xs text-zinc-500">
            {uploading ? "Envoi…" : "Vérification…"}
          </span>
        ) : null}
      </div>
    </div>
  );
}
