# Reprise des saisies — Implementation Plan

> **For agentic workers:** steps use checkbox syntax. You implement ONE task; read the spec first.

**Goal:** what is typed in a form survives a reload, and the update banner says so.

**Architecture:** a pure module reads and writes drafts in `localStorage`; one hook ties it to a form's state; one component shows « Saisie reprise ». Each form declares its fields (label + zod schema) and how to take a value back.

**Spec:** `docs/superpowers/specs/2026-12-30-reprise-des-saisies-design.md`

## Global Constraints

- UI copy in French, exactly as quoted. Code, comments, commits in English.
- Project conventions apply (`CLAUDE.md`, `docs/`): blank lines around return/if/for/try, braces, no inline return, bare single arrow param, no native dialogs, no duplicated blocks (Sonar gate: 3 % on new code).
- 100 % coverage on `src/lib` as configured. TDD for pure modules.
- Never `git add -A`; stage named paths. No push.
- Never keep a password, a code or a sign-in address in a draft.
- Leaving a page or unmounting never clears a draft. Only `forget()` / `restart()` do.

## Review Focus

- Reload between the tie and its settling: the count is still there.
- The record was changed elsewhere: untouched fields take the new values, touched ones resume with the warning.
- Malformed, foreign or older stored JSON: never throws, never crashes the form.
- Storage unavailable or full: the form works, without a draft.
- Another account on the same phone: sees nothing.

---

### Task 1: The common tool, with feedback and FAQ as first users

**Files:** create `src/lib/ui/form-draft.ts` (+ `.test.ts`), `src/lib/hooks/use-form-draft.ts`, `src/components/DraftNotice.tsx`, `tests/e2e/form-draft.spec.ts`; modify `src/app/layout.tsx`, `src/components/MoreSheet.tsx`, `src/app/feedback/_components/FeedbackManager.tsx`, `src/app/faq/_components/FaqManager.tsx`, `src/components/FaqEntryForm.tsx`.

**Produces:**

```ts
// src/lib/ui/form-draft.ts — pure, storage injected
export interface DraftField<T> { label: string; schema: z.ZodType<T> }
export type DraftFields<V> = { [K in keyof V]-?: DraftField<V[K]> };
export interface ResumedDraft<V> { value: V; lost: string[]; changed: boolean }
export const DRAFT_LIFETIME_MS = 24 * 60 * 60 * 1000;
export function draftKey(owner: string, form: string): string; // `boardmate.draft.${owner}.${form}`
export function writeDraft<V extends object>(storage: Storage, key: string, fields: DraftFields<V>, baseline: V, value: V, now: number): void;
export function readDraft<V extends object>(storage: Storage, key: string, fields: DraftFields<V>, baseline: V, now: number): ResumedDraft<V> | null;
export function clearDrafts(storage: Storage, prefix?: string): void; // every draft, or those under a prefix
export function dropExpiredDrafts(storage: Storage, now: number): void;
export function removeDraft(storage: Storage, key: string): void; // exactly this one
export function draftId<T extends string>(): z.ZodType<T>; // schema of a field holding a branded id
export function serialiseDraftValue(value: unknown): string; // key order ignored

// src/lib/hooks/use-form-draft.ts
export interface FormDraft { resumed: { lost: string[]; changed: boolean } | null; forget: () => void; restart: () => void }
export function useFormDraft<V extends object>(options: {
  /** Which form, and on what: `faq.<id>`, `count.<gameId>.sheet`. Null: not ready, nothing kept. */
  form: string | null;
  fields: DraftFields<V>;   // module-level constant, or memoised
  value: V;                 // the state as it stands
  onResume: (value: V) => void; // puts a whole value into the form's state
}): FormDraft;
export function forgetDrafts(formPrefix: string): void; // for this account
export function forgetEveryDraft(): void; // signing out

// src/components/FaqEntryForm.tsx — shared by the screen and the play panel
export interface FaqWriting { kind: FaqKind; question: string; answer: string; section: FaqScope | null }
export const FAQ_DRAFT_FIELDS: DraftFields<FaqWriting>;
export function faqWriting(written: Omit<FaqWriting, "section">, section: FaqScope | null): FaqWriting;
// FaqEntryForm takes an optional `draft?: FormDraft` and draws the notice itself.

// src/components/DraftNotice.tsx
export function DraftNotice(props: Readonly<{ draft: FormDraft }>): ReactNode; // null when nothing was resumed
```

**Decisions:**

- Stored: `{ savedAt, fields: { [key]: { label, value, base } } }`, only for fields whose JSON differs from the baseline. No touched field left → the entry is removed.
- Reading: older than 24 h or unreadable → removed, null. Otherwise baseline + each stored field that still exists and passes its schema; the others' labels go in `lost`. `changed` when a resumed field's `base` differs from today's baseline.
- Hook: the baseline is `value` when `form` first becomes non-null (or changes). Read in a layout effect at that moment, then write synchronously on every later change of the serialised value. `forget()` removes the draft, makes the current value the new baseline and hides the notice. `restart()` puts the baseline back through `onResume`, removes the draft, hides the notice. All storage access is guarded: a throw is swallowed (no report).
- Owner: `<body data-account={user.id}>` in the root layout, when signed in; the hook reads `document.body.dataset.account`. Absent → nothing kept.
- Sign-out: the form's `onSubmit` in `MoreSheet` clears every draft.
- Notice copy: « Saisie reprise », button « Effacer », confirmed with `ConfirmDialog` (« Effacer la saisie reprise ? », « Effacer »). When `lost`: « Ces champs n'existent plus et n'ont pas été repris : A, B. » When `changed`: « Ces informations ont changé depuis : vérifie avant d'enregistrer. »
- FAQ: a new entry is `faq.new` and keeps its scope as a field, taken back with it; an edited one is `faq.<entryId>`. Feedback is `feedback`.

**Settled while building Task 1:**

- A kept field holds on to the `base` it was first typed over: the resumed value is written again at once, and the « changed » warning would otherwise be gone after a second reload.
- A draft whose every field the form already holds, with nothing lost, is removed: no notice over nothing.
- Expiry is at 24 h, not after.
- `forget()` takes the baseline at the **next render**, so reset the state in the same tick (after an `await`, not before it).
- A form closed (`null`) and back with the state it was left with keeps its baseline; back with another value, it is read anew.
- `faq.new` keeps its section through `section`, `null` until something is written: a field equal to the baseline is not stored, and the section the form opens on is usually the one written in.

**Using the hook:** call it where the state lives; give `form` only once the state holds what the form opens on (nothing may re-seed it afterwards); keep `form` non-null while a state that outlives the closing is alive. Values go through JSON: no `Set`, `Map` or `File`.

**Tests:** unit for every line above (round trip, only touched fields, removal when back to baseline, expiry at 24 h exactly, malformed JSON, unknown field named in `lost`, field failing its schema, `changed`, prefix clearing leaves other keys, throwing storage). E2E: type feedback → reload → text back with « Saisie reprise »; « Effacer » empties it and a reload stays empty; send → reload → nothing; FAQ new entry keeps its section; sign out → no `boardmate.draft.` key left.

### Task 2: Counting the points, the leave guard and the banner

**Files:** `CategoryScoreEntry.tsx`, `PairScoreEntry.tsx`, `EndControls.tsx`, `StagePointsPrompt.tsx`, `BetPointsPrompt.tsx` and their callers, `PlayingGame.tsx`, `EndedGame.tsx` or wherever `status === "ended"` is reached, `LeaveGuard.tsx`, `UpdateBanner.tsx`, `Modal.tsx`; delete `counting-registry.ts` (+ test) and `use-counting.ts`; `tests/e2e/update-banner.spec.ts`, new `tests/e2e/count-draft.spec.ts`; the banner's spec document.

- Forms: `count.<gameId>.sheet`, `.piles`, `.totals`, `.winner`, `.stage.<n>`. Cancelling forgets the draft AND empties the form where its state outlives the closing. Handing in does not forget: `forgetDrafts("count.<gameId>.")` runs once the loaded game is `ended`. A stage's draft is forgotten once that stage is written.
- Read-only lines are never kept: they follow the game.
- `LeaveGuard`: no more `beforeunload`, no more counting registry. Dialog text: « Les scores saisis sont gardés sur ce téléphone. » then « Un autre joueur pourra alors reprendre le comptage. », neither in red.
- Banner: title « Une nouvelle version est en ligne », text « Recharge la page : ta saisie en cours sera conservée. », one button that reloads at once. Lower `--update-h` in `globals.css` to what the text needs at 320 px wide.
- `Modal`: two modals closed in any order must leave `body` scrollable — count the locks.

**Tests:** e2e — sheet half filled, reload through the banner, no browser question (`page.on("dialog")` must never fire), reopen, cells are there, finish the party; piles; totals; tie then reload before settling; party ended by another phone → no draft left; cancel → empty. Existing leave-guard specs updated to the new wording.

### Task 3: Past parties, corrections, new party

**Files:** `FinishedGameForm.tsx`, `use-teams` if its pick must be resumed, `ScoreCorrection.tsx`, `TimeCorrection.tsx`, `NewGameFunnel.tsx`, `RecapStep.tsx`; new `tests/e2e/party-draft.spec.ts`.

- `finished`, `correct-scores.<gameId>`, `correct-time.<gameId>`, `new-game`. Keep ids, never whole games or players: they are looked up again once the lists are loaded (`form: null` until then); one that is gone counts as lost, under its label.
- A date, a step or a mode is a field like any other. `new-game` keeps the step only as far as what was taken back allows.
- Forgotten once saved, on cancel, and for `new-game` once the party is created.

**Tests:** e2e — past party half filled, reload, everything back, saved; correction resumed; funnel resumed at the players step; a player deactivated meanwhile does not break it.

### Task 4: Catalogue and administration

**Files:** `BoardgameForm.tsx`, `use-logo-field.ts`, `ScenarioEditor.tsx`, `ScenarioImportSheet.tsx`, `ConfigsManager.tsx`, `ConfigDefaultsEditor.tsx`, `ConfigTemplateEditor.tsx`, `StageSettingsSection.tsx`, `PhaseClocksSection.tsx`, `RoleEditor.tsx`, play `FaqPanel.tsx`, `use-new-player.tsx`; new `tests/e2e/catalogue-draft.spec.ts`.

- Forms: `boardgame.new|<id>`, `scenario.new|<id>`, `scenario-import`, `config.<boardgameId>.new|<configId>`, `config-defaults.<boardgameId>`, `config-template.<boardgameId>`, `stages.<boardgameId>`, `phase-clocks.<boardgameId>`, `role.new|<id>`, `faq.play.<gameId>.new|<id>`, `player.new`.
- Schemas are checked against the state's type by `DraftFields<V>`: no `z.any()`, no cast. A nested spec reuses the validator the import already has.
- Logo: url, source, typed link and editing are kept; upload and check flags never. Resumed while an upload was under way → « Choisis l'image de nouveau : son envoi n'était pas terminé. »
- Scenario editor: a resumed draft counts as `dirty`. Its leave question stays (closing is cancelling).
- Clicking « Annuler » or the cross forgets the draft.

**Tests:** e2e — game sheet edited, reload, back, saved, nothing left; scenario map painted then resumed; configuration; role with ticked rights.
