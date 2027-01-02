/**
 * Repository interfaces — the anti-lock-in seam.
 *
 * UI and hooks depend ONLY on these interfaces, never on a vendor SDK.
 * Swapping the backend (Supabase -> anything) means rewriting only the adapter
 * under `./supabase`, not the application.
 */
import type {
  Account,
  AccountEvent,
  AuditEntry,
  BlockDuration,
  Boardgame,
  BoardgameId,
  BoardgameUpdate,
  ClaudeConnection,
  Config,
  ConfigId,
  ConfigTemplate,
  ConfigValues,
  DeviceSession,
  Extension,
  ExtensionScenario,
  ExtensionScenarioId,
  ExtensionScenarioUpdate,
  FaqEntry,
  FaqEntryId,
  FaqEntryUpdate,
  Feedback,
  FieldSpec,
  Game,
  GameId,
  GameListItem,
  GameSessionId,
  GameStatsRecord,
  GameStatus,
  GameTurnId,
  HeldRole,
  IncidentDetail,
  NewBoardgame,
  NewConfig,
  NewExtensionScenario,
  NewFaqEntry,
  NewFeedback,
  NewFinishedGame,
  NewGame,
  NewPlayer,
  NextPhase,
  OwnerAccount,
  Permission,
  Player,
  PlayerId,
  PlayerUpdate,
  PopulatedGame,
  Role,
  RoleId,
  RoleSimulation,
  SecurityIncident,
  StageAdvance,
  StageScore,
  TieBreakRecord,
  TurnMode,
  UserId,
} from "@/lib/domain";

/** Call to stop a realtime subscription. */
export type Unsubscribe = () => void;

export interface PlayerRepository {
  list(): Promise<Player[]>;
  get(id: PlayerId): Promise<Player | null>;
  /** Rejects with `DuplicateNameError` if the name is already taken. */
  create(input: NewPlayer): Promise<Player>;
  /** Rejects with `DuplicateNameError` if the new name is already taken. */
  update(id: PlayerId, patch: PlayerUpdate): Promise<Player>;
  /**
   * Activate / deactivate a player. A deactivated player drops out of
   * selection lists but keeps its history — the right choice once a player has
   * played and can no longer be deleted.
   */
  setActive(id: PlayerId, isActive: boolean): Promise<Player>;
  /**
   * Permanently deletes a player. Only possible while they have no game
   * history; rejects with `PlayerInUseError` once they've taken part in a game.
   */
  remove(id: PlayerId): Promise<void>;
  subscribe(onChange: () => void): Unsubscribe;
}

export interface BoardgameRepository {
  list(): Promise<Boardgame[]>;
  get(id: BoardgameId): Promise<Boardgame | null>;
  create(input: NewBoardgame): Promise<Boardgame>;
  update(id: BoardgameId, patch: BoardgameUpdate): Promise<Boardgame>;
  /**
   * Activate / deactivate a boardgame. A deactivated boardgame drops out of
   * selection lists but keeps its history — the right choice once it has games
   * and can no longer be deleted.
   */
  setActive(id: BoardgameId, isActive: boolean): Promise<Boardgame>;
  /**
   * Permanently deletes a boardgame. Only possible while it has no games;
   * rejects with `BoardgameInUseError` once a game has been played with it.
   */
  remove(id: BoardgameId): Promise<void>;
  /**
   * Adds one drawn milestone (`Milestone.drawn`) to the game's list, for every
   * party from now on.
   *
   * @throws DuplicateNameError when the list already holds it.
   */
  addDrawnMilestone(
    id: BoardgameId,
    entry: { key: string; label: string; hint: string; points: number },
  ): Promise<void>;
  /**
   * Puts right the drawn milestone filed under `entry.key`, which stays its key
   * whatever its name becomes.
   *
   * @throws DuplicateNameError when another one has that name.
   */
  editDrawnMilestone(
    id: BoardgameId,
    entry: { key: string; label: string; hint: string; points: number },
  ): Promise<void>;
  /**
   * Takes a drawn milestone out of the game's list.
   *
   * @throws MilestoneInUseError when a party has drawn it or given it out.
   */
  removeDrawnMilestone(id: BoardgameId, key: string): Promise<void>;
  /** Uploads a logo image and returns its public URL. */
  uploadLogo(file: File): Promise<string>;
  subscribe(onChange: () => void): Unsubscribe;
}

export interface ConfigRepository {
  /** The fixed template describing the fields for a boardgame. */
  getTemplate(boardgameId: BoardgameId): Promise<ConfigTemplate | null>;
  listTemplates(): Promise<ConfigTemplate[]>;
  /**
   * Rewrites the template's field defaults from `defaults` (keyed by field key)
   * — the values that pre-fill every new config for this boardgame. Only scalar
   * leaf fields carry a default; object/array fields are left untouched. Lets
   * the owner tune a game's default configuration (timer included) from the UI
   * instead of editing the seed data.
   */
  updateTemplateDefaults(
    boardgameId: BoardgameId,
    defaults: ConfigValues,
  ): Promise<ConfigTemplate>;
  /**
   * Creates or replaces the template's FIELD DEFINITIONS (the schema of tunable
   * parameters — timer, options…), upserting the single config_templates row
   * for the boardgame. Lets the owner define a game's configuration from the UI
   * rather than the seed data.
   */
  saveTemplateFields(
    boardgameId: BoardgameId,
    fields: FieldSpec[],
  ): Promise<ConfigTemplate>;
  /** Config instances, optionally filtered by boardgame. */
  list(boardgameId?: BoardgameId): Promise<Config[]>;
  get(id: ConfigId): Promise<Config | null>;
  create(input: NewConfig): Promise<Config>;
  update(
    id: ConfigId,
    patch: { name?: string; values?: ConfigValues },
  ): Promise<Config>;
  remove(id: ConfigId): Promise<void>;
  subscribe(onChange: () => void): Unsubscribe;
}

/** One tap on the dice bar: the summed value, under an id the phone draws. */
export interface DiceTap {
  id: string;
  value: number;
}

/** Where a phone shows a game to be, whether or not it still is. */
export interface ShownTurn {
  turn: number;
  stage: number;
  phase: number;
  /** Null when nobody is up: a turn, or a phase, everybody plays at once. */
  playerId: PlayerId | null;
}

/**
 * The turn a game ends on. Ending takes the place of « Tour suivant » for it, so
 * it carries everything that button would have recorded.
 */
export interface ClosingTurn {
  elapsedSeconds: number;
  pauseCount: number;
  pauseDurationSeconds: number;
  overtimeSeconds: number;
  turnMode: TurnMode;
  blockedById: PlayerId | null;
  waitedSeconds: number;
  /** The game plays in stages, so the turn is stamped with the one it is in. */
  staged: boolean;
}

/**
 * Who holds the score form of a party, from this phone's side: nobody, this
 * phone, or another one — and since when, for the take-over offered ten
 * minutes on.
 */
export interface ScoringLock {
  holder: "me" | "other" | null;
  lockedAt: Date | null;
}

export interface GameRepository {
  /**
   * Defaults to ongoing games only when no filter is given. Each item carries
   * its participants in play order (for the games list).
   */
  list(filter?: { status?: GameStatus }): Promise<GameListItem[]>;
  /**
   * All finished games reduced to what the global stats page averages
   * (boardgame, participants + winner/score, turn log). One query for the lot.
   */
  listStats(): Promise<GameStatsRecord[]>;
  /**
   * Every party of one sitting, oldest first — how the play screen says which
   * party of the evening is on the table, and how the earlier ones went.
   * Nothing about a sitting is stored, so this query *is* the evening.
   */
  listBySession(sessionId: GameSessionId): Promise<GameListItem[]>;
  getPopulated(id: GameId): Promise<PopulatedGame | null>;
  create(input: NewGame): Promise<Game>;
  /**
   * Records an already-played game directly as `ended`, with its participants,
   * winner and final scores but no turn/dice log — so it still counts in the
   * game and player statistics.
   */
  createFinished(input: NewFinishedGame): Promise<Game>;
  /**
   * Permanently deletes a game and all its rows (turns, scores, dice) — used to
   * abandon a game in progress. History deletion goes through this too, but the
   * UI only offers it for ongoing games.
   */
  remove(id: GameId): Promise<void>;
  /**
   * « Tour précédent »: hands the turn just recorded back to whoever played it,
   * when {@link undoableTurn} allows it — the counters and the current player
   * go back, the turn's row is dropped (it will be recorded again, whole, when
   * that player is done), and so is the pass it was, if it was one.
   *
   * `fromTurn` is the turn the phone was showing: the game only goes back from
   * there, so two phones pressing together walk it back once, not twice.
   *
   * Returns the seconds the handed-back turn had already run, so its clock can
   * pick up where it stopped; null when there was nothing to hand back, or when
   * another phone moved the game first.
   */
  undoTurn(id: GameId, fromTurn: number): Promise<number | null>;
  /**
   * Ends the preparation phase every game opens on: the table has set the box
   * up and starts its first turn. A no-op on a game already launched, so two
   * phones tapping together date it once.
   */
  launch(id: GameId): Promise<void>;
  /**
   * « Terminer la partie »: records the turn the party stops on and moves it
   * to `scoring`, where the points are counted. The end time is set now, not
   * when the sheet is handed in.
   *
   * @throws AlreadyEndedError when another phone stopped or ended it first.
   * @throws TurnMovedError when the game is no longer where `shown` has it,
   *   with nothing written.
   */
  stop(
    id: GameId,
    closingTurn: ClosingTurn | null,
    shown?: ShownTurn,
  ): Promise<void>;
  /**
   * « Reprendre la partie »: takes a stopped party back to `ongoing`. The turn
   * it stopped on comes back off the books, and its seconds are returned so
   * the clock picks up where it stood; null when the stop recorded no turn.
   *
   * @throws AlreadyEndedError when the party is no longer waiting for its
   * points — resumed or ended from another phone.
   * @throws ScoringLockedError when another phone is filling the score sheet.
   */
  resume(id: GameId): Promise<number | null>;

  /**
   * Records the current turn — its active time, any pauses (count + total
   * paused seconds, ≥ 5 s each), and the overtime taken beyond the allotted
   * duration — then advances. Sequential games rotate to the next player; for a
   * `simultaneous` game (`opts.turnMode`) the whole round advances at once, the
   * turn is recorded with no owner, and `opts.blockedById` optionally flags the
   * player the table waited on — for `opts.waitedSeconds` (tap → advance).
   *
   * `opts.advance` is how the boardgame's stages end, when it has any (see
   * `StageSpec`). `"pass"` rotates only between the players still in:
   * `opts.passing` ends the current player's generation, and once the last one
   * has passed the next generation opens on the seat holding the first-player
   * marker. `"schedule"` follows the game's own calendar — a stage lasts its
   * recorded number of laps, and the marker moves along at each new one.
   *
   * All or nothing: the turn, the pass it makes, the phase it closes and the
   * game's step are written together, and a turn is only ever recorded once.
   *
   * @throws TurnMovedError when the game moved or ended while this was sent —
   *   another phone pressed first, say — with nothing written.
   */
  advanceTurn(
    id: GameId,
    elapsedSeconds: number,
    pauseCount: number,
    pauseDurationSeconds: number,
    overtimeSeconds: number,
    opts?: {
      turnMode?: TurnMode;
      blockedById?: PlayerId | null;
      waitedSeconds?: number;
      /** How the boardgame's stages end; omitted for a game turning in laps. */
      advance?: StageAdvance;
      /** The player who just played passes: no more turns this generation. */
      passing?: boolean;
      /**
       * The game is one single generation (`StageSpec.single`): each player's
       * turns are then numbered on their own, the round being the turn the
       * player up is about to take.
       */
      single?: boolean;
      /**
       * What the phone was showing. When the game is no longer there — another
       * phone played, stepped it back or closed the phase — nothing is
       * written, and the call throws `TurnMovedError`.
       */
      shown?: ShownTurn;
      /**
       * Where the phases put the game when that last pass would otherwise open
       * the next generation. A game split into phases has more to play after
       * the turns are over — Terraforming Mars still has its production to
       * resolve — so the pass-out closes the *phase*, and the generation only
       * turns over once the last phase does. Omitted for a game with no phases,
       * which keeps the plain behaviour.
       */
      phaseOut?: NextPhase;
      /**
       * The phase these turns are being played in. A phase played in turns has
       * no « Phase terminée » to press, so it is banked here instead — when the
       * turns run out — and shows up in the per-phase statistics beside the
       * ones the table closes by hand. Omitted for a game with no phases.
       */
      phaseKey?: string;
      /**
       * The season this turn takes its player into, 1-based, in a game played
       * in seasons (`StageSpec.seasons`). Written with the turn, so « Tour
       * précédent » takes both back. Omitted for a plain turn.
       */
      opensSeason?: number;
    },
  ): Promise<void>;
  /**
   * Puts a player in the season they are really in, for a table that forgot to
   * say it changed. No turn is touched: what « Tour précédent » would undo
   * stays what it was.
   */
  setPlayerSeason(
    id: GameId,
    playerId: PlayerId,
    season: number,
  ): Promise<void>;
  /**
   * Closes the phase the table is in, banking how long it took, and moves to
   * the next one — or opens the next generation when that was the last.
   *
   * `durationS` is added to whatever that phase already holds for the stage, so
   * a phase closed too early and picked up again keeps one honest total. The
   * seconds and the step are written together, or not at all.
   *
   * @throws TurnMovedError when the phase was already closed, or the game moved,
   *   since the phone last read it — with nothing written.
   */
  endPhase(
    id: GameId,
    input: {
      /** The phase's key in the boardgame's `phases`. */
      phaseKey: string;
      /** Active seconds it took (pauses excluded). */
      durationS: number;
      /**
       * The seconds the phone knows the phase to hold already. A manche played
       * as one phase leaves the game where it stands when it is banked, and
       * only this tells a press sent twice (Phase 10).
       */
      heldS?: number;
      /** Where the phase list says the game goes next. */
      next: NextPhase;
      /**
       * What the phone was showing (see `advanceTurn`). Who is up is compared
       * only when it is there: a manche the table closes itself has nobody up.
       */
      shown?: Omit<ShownTurn, "playerId"> & Partial<ShownTurn>;
    },
  ): Promise<void>;
  /**
   * Records what each player scored on one stage's goal, at the moment that
   * stage ends. Replaces whatever was entered for that stage, so a mistyped
   * total can be corrected without leaving a second row behind. Throws
   * `TurnMovedError` when they are refused because the party is over.
   */
  setStageScores(
    id: GameId,
    stage: number,
    points: Array<Omit<StageScore, "stage">>,
  ): Promise<void>;
  /**
   * Puts the table back in the right order, for a seating mis-entered at
   * launch. `playerIds` is the new seat order and must name every player of the
   * game exactly once — it is a permutation of the table, never a way to add or
   * drop somebody.
   *
   * Only for a game still in progress: on a game scored in shared piles the
   * seating is the pairing, so moving it after the scores are in would silently
   * change them (see `canReorderSeats`).
   */
  setSeatOrder(id: GameId, playerIds: PlayerId[]): Promise<void>;
  /**
   * Opens the stage after `stage` in a game whose stages the table closes itself
   * (`manual`). No turn is recorded because none was ever timed: such a game
   * counts manches, not turns, so all three counters move together and the
   * manche stays the only thing the screen has to show.
   *
   * @throws TurnMovedError when `stage` is no longer the one being played.
   */
  advanceStage(id: GameId, stage: number): Promise<void>;
  /**
   * How many laps of the table a phase of a stage has taken so far, counted by
   * the table (Phase 10's manches). Written as the count goes up, so a party
   * left and picked up later finds it where it was; the phase's banked time is
   * left alone.
   */
  setPhaseLaps(
    id: GameId,
    stage: number,
    phaseKey: string,
    laps: number,
  ): Promise<void>;
  /** Sets one player's current score (live scoring), logged at the given tour. */
  setScore(
    id: GameId,
    playerId: PlayerId,
    score: number,
    round: number,
  ): Promise<void>;
  /**
   * Records one dice roll for the game's roll log. The same `roll.id` sent
   * again rewrites the roll instead of adding one.
   */
  addDiceRoll(id: GameId, roll: DiceTap): Promise<void>;
  /**
   * Gives a milestone to a player, in the generation the game is currently in.
   * A milestone somebody already holds is **not** re-assigned: the database
   * refuses the second claim, and the caller is told so — two phones tapping at
   * the same moment is a real way to play, and only the first tap may win.
   *
   * `points` is what this claim is worth when it is not what the catalogue
   * says (see `MilestoneClaim.points`).
   *
   * @throws AlreadyClaimedError when the milestone is already taken.
   */
  claimMilestone(
    id: GameId,
    playerId: PlayerId,
    milestoneKey: string,
    points?: number,
  ): Promise<void>;
  /** Takes a milestone back, for one given to the wrong player. */
  releaseMilestone(id: GameId, milestoneKey: string): Promise<void>;
  /** Sets what a claim is worth, for an event whose points vary. */
  setMilestonePoints(
    id: GameId,
    milestoneKey: string,
    points: number,
  ): Promise<void>;
  /**
   * Puts a drawn milestone on the table of this party, or takes it off it.
   * Refused once the draw is full, and for one that somebody holds.
   */
  drawMilestone(
    id: GameId,
    milestoneKey: string,
    drawn: boolean,
  ): Promise<void>;
  /**
   * Ends the game, marks the winner(s), and (for scored games) records each
   * player's final score — plus, for category-scored games, the per-category
   * `breakdown` (category key → points) that sums to it. `winnerIds` holds
   * several players on a shared victory (ex æquo the game's tie-break rules
   * couldn't separate); `tieBreak` records what was applied, for the recap.
   *
   * A party ends **once**: the whole table has the screen open while the points
   * are counted, and a second phone recording its own totals would overwrite
   * the first count with nobody the wiser. The first one through stands, the
   * others are refused — and while a phone holds the score form (see
   * {@link claimScoring}), only that phone may record the party.
   *
   * `closingTurn` is the turn the game ends on, which no « Tour suivant » will
   * ever record: null when the game was not in a turn.
   *
   * The closing turn, the scores, the winners and the end are written in one
   * go, the end last: whole or not at all.
   *
   * @throws AlreadyEndedError when the game is already over.
   * @throws ScoringLockedError when another phone holds the score form.
   */
  end(
    id: GameId,
    winnerIds: PlayerId[],
    scores?: Array<{
      playerId: PlayerId;
      score: number;
      breakdown?: Record<string, number>;
    }>,
    tieBreak?: TieBreakRecord | null,
    closingTurn?: ClosingTurn | null,
  ): Promise<void>;
  /**
   * Ends a cooperative game on a *shared* outcome: `won` marks every player a
   * winner, otherwise none — the group wins or loses together (no individual
   * winner). Scored coop games will refine this later.
   *
   * @throws AlreadyEndedError when the game is already over — see {@link end}.
   * @throws ScoringLockedError when another phone holds the score form.
   */
  endCoop(
    id: GameId,
    won: boolean,
    closingTurn?: ClosingTurn | null,
  ): Promise<void>;
  /**
   * Ends a game won by a camp: how the party ended for each player, and the
   * winners that makes — those whose fate belongs to the winning camp, nobody
   * when it won empty. Several winners are a camp, never an ex æquo.
   *
   * @throws AlreadyEndedError when the game is already over — see {@link end}.
   * @throws ScoringLockedError when another phone holds the score form.
   */
  endCamps(
    id: GameId,
    winnerIds: PlayerId[],
    fates: Array<{ playerId: PlayerId; fate: string }>,
    closingTurn?: ClosingTurn | null,
  ): Promise<void>;
  /**
   * Rewrites the scores of an already-ended game: each player's total and the
   * detail kept behind it — `null` clears a detail that no longer adds up to a
   * corrected total. Every player's `is_winner` is reset, then the given
   * winner(s) are set — several on a shared victory — and the tie-break record
   * replaced. Used to fill in a category game logged with only a total, and to
   * correct a finished party's scores.
   */
  rescore(
    id: GameId,
    winnerIds: PlayerId[],
    scores: Array<{
      playerId: PlayerId;
      score: number;
      breakdown: Record<string, number> | null;
    }>,
    tieBreak?: TieBreakRecord | null,
  ): Promise<void>;
  /**
   * Corrects an ended game's time in one go: how long some turns lasted — with
   * the overtime that goes with each — the phase times that bank them, and its
   * dates (null leaves them as they are). Only the rows given are touched:
   * « Temps de jeu » and every figure read off the turns follow on their own.
   * All of it lands, or none: a correction cut short never leaves half the
   * turns scaled.
   *
   * @throws when the party is not ended, or a row given could not be written
   *   (no right to) — nothing is written then.
   */
  correctTime(
    id: GameId,
    correction: {
      turns: Array<{ id: GameTurnId; durationS: number; overtimeS: number }>;
      phases: Array<{ stage: number; phaseKey: string; durationS: number }>;
      dates: {
        startedAt: string;
        playStartedAt: string | null;
        endedAt: string | null;
      } | null;
    },
  ): Promise<void>;
  subscribe(onChange: () => void): Unsubscribe;
  /**
   * Takes the score form of a party not yet ended for this phone, or keeps it, and
   * says who holds it afterwards — another phone that got there first, if one
   * did. `takeOver` takes it from that phone, which the database allows only
   * ten minutes after it was taken.
   */
  claimScoring(
    id: GameId,
    options?: { takeOver?: boolean },
  ): Promise<ScoringLock>;
  /** Gives the score form back, if this phone holds it. */
  releaseScoring(id: GameId): Promise<void>;
  /**
   * Gives the score form back as the page goes away (tab closed, app sent off):
   * the request has to outlive the page, so it cannot wait on anything.
   */
  releaseScoringOnExit(id: GameId): void;
  /**
   * Calls back once another phone has launched a party still being prepared
   * on this one.
   */
  watchLaunch(id: GameId, onLaunched: () => void): Unsubscribe;
  /**
   * Calls back with the party's status each time its row moves — stopped,
   * resumed, ended — so every phone at the table follows. The status is the
   * one stored when the call lands, never the one a late change carried.
   */
  watchStatus(id: GameId, onChange: (status: GameStatus) => void): Unsubscribe;
  /** Follows who holds the score form of a party, as other phones take it. */
  watchScoringLock(
    id: GameId,
    onChange: (lock: ScoringLock) => void,
  ): Unsubscribe;
}

export interface FeedbackRepository {
  /** Improvement ideas, newest first. */
  list(): Promise<Feedback[]>;
  create(input: NewFeedback): Promise<Feedback>;
}

export interface ExtensionRepository {
  /** The active extensions (with their scenarios) available for a base game. */
  listByBase(baseGameId: BoardgameId): Promise<Extension[]>;
  /**
   * Every active extension, whatever the game — what a screen that spans all of
   * them needs (the FAQ offers a section per extension and has to name them).
   * `withRetired` adds the ones no longer offered: the stats still read the
   * parties played with them.
   */
  listAll(options?: { withRetired?: boolean }): Promise<Extension[]>;
  /**
   * One extension by its stable key — how a screen built around a specific
   * extension (the Marins board generator) finds it without knowing an id.
   */
  getByKey(key: string): Promise<Extension | null>;
  /** Saves a scenario authored in the app (the Marins scenario editor). */
  createScenario(input: NewExtensionScenario): Promise<ExtensionScenario>;
  updateScenario(
    id: ExtensionScenarioId,
    patch: ExtensionScenarioUpdate,
  ): Promise<ExtensionScenario>;
  /**
   * Permanently deletes an authored scenario. Only possible while no game has
   * been played with it; rejects with `ScenarioInUseError` otherwise.
   */
  deleteScenario(id: ExtensionScenarioId): Promise<void>;
}

export interface FaqRepository {
  /**
   * The whole FAQ, every scope together. It is a handful of questions per game,
   * and loading it in one go is what lets a search answer across all of them —
   * you rarely know which rulebook holds the answer before you find it.
   */
  list(): Promise<FaqEntry[]>;
  create(input: NewFaqEntry): Promise<FaqEntry>;
  update(id: FaqEntryId, patch: FaqEntryUpdate): Promise<FaqEntry>;
  remove(id: FaqEntryId): Promise<void>;
  /** Persists a new reading order, as returned by `moveEntry`. */
  reorder(changes: Array<{ id: FaqEntryId; sortOrder: number }>): Promise<void>;
}

export interface AccessRepository {
  /**
   * The permission catalogue. Readable by anyone signed in: the grid has to
   * render, and knowing that a permission exists grants nothing.
   */
  listPermissions(): Promise<Permission[]>;
  /** Every role with the permissions it grants. Needs `roles.read`. */
  listRoles(): Promise<Role[]>;
  /**
   * The permissions of the signed-in account, for the UI to hide what it must.
   * Hiding is comfort only — the policies are the gate.
   */
  myPermissions(): Promise<string[]>;
  /**
   * Creates a role with the permissions ticked for it, all or nothing: a
   * refused one leaves no role behind. Needs `roles.create`, plus
   * `roles.update` as soon as it holds a permission.
   */
  createRole(
    label: string,
    description: string | null,
    permissionKeys: string[],
  ): Promise<Role>;
  /**
   * Rewrites what a role is called and what it is for. The key it was filed
   * under never moves, so whatever already refers to it still finds it.
   */
  updateRoleIdentity(
    roleId: RoleId,
    label: string,
    description: string | null,
  ): Promise<void>;
  /**
   * Brings a role's grants to exactly `permissionKeys`, all or nothing: two
   * saves at the same moment end with one of the two lists, never their union.
   * Only the difference is written, so the history says what really changed.
   *
   * `seenKeys` is what the role held when the change was decided: it throws
   * `RoleChangedError` when that is no longer so. `identity` renames the role
   * along with it, and is left alone when omitted.
   */
  setRolePermissions(
    roleId: RoleId,
    permissionKeys: string[],
    seenKeys: string[],
    identity?: Pick<Role, "label" | "description">,
  ): Promise<void>;
  /**
   * Drops a role. Refused by the database when somebody still wears it — the
   * foreign key cascades, so nothing but that guard stands between a delete and
   * a silent mass un-assignment.
   */
  deleteRole(roleId: RoleId): Promise<void>;
  /**
   * The accounts a role may be handed to, with the roles they already wear.
   * Needs `roles.read`, and comes back empty without it — the authentication
   * schema is unreachable from here, so this goes through a database function
   * that answers for its own permission.
   */
  listAccounts(): Promise<Account[]>;
  /**
   * Hands a role to an account. Needs `roles.assign`, and the database refuses
   * an administrator role whoever asks.
   */
  assignRole(userId: UserId, roleId: RoleId): Promise<void>;
  /**
   * Takes a role back from an account. Same permission, same refusal on an
   * administrator role — that one is undone with a hand on the database.
   */
  unassignRole(userId: UserId, roleId: RoleId): Promise<void>;
  /**
   * Starts looking at the application through `roleIds`, and answers when that
   * lapses. Needs the *real* `roles.read`, so a running simulation is never what
   * decides whether it may be changed.
   *
   * It can only ever narrow: the database intersects the roles asked for with
   * the ones the account really holds. Administrator roles are refused.
   */
  startRoleSimulation(roleIds: RoleId[]): Promise<void>;
  /**
   * Goes back to being oneself. Asks for no permission on purpose — the account
   * that needs this most is the one whose simulation just took its rights away.
   */
  stopRoleSimulation(): Promise<void>;
  /** The view currently in force, or `null` when the account is simply itself. */
  currentRoleSimulation(): Promise<RoleSimulation | null>;
}

/**
 * The modification history. Read-only by construction: the database writes it
 * by trigger and grants nobody an insert, so there is no `create` to offer and
 * no `remove` either — an editable history proves nothing.
 */
export interface AuditRepository {
  /**
   * The newest entries first, capped: the screen pages through them rather
   * than pulling a table that only ever grows.
   */
  list(options?: { limit?: number; before?: number }): Promise<AuditEntry[]>;
}

/**
 * « Mon compte »: what the signed-in account holds and where it is signed in.
 * Everything is scoped to the caller by the SQL functions themselves.
 */
export interface AccountRepository {
  heldRoles(): Promise<HeldRole[]>;
  sessions(): Promise<DeviceSession[]>;
  /**
   * @throws CurrentSessionError the session is the one making the call.
   * @throws AccountItemNotFoundError unknown id, or not the caller's.
   */
  revokeSession(id: string): Promise<void>;
  /** Signs out every device but the current one. */
  signOutOthers(): Promise<void>;
  claudeConnections(): Promise<ClaudeConnection[]>;
  /** @throws AccountItemNotFoundError unknown family, or not the caller's. */
  revokeClaudeConnection(family: string): Promise<void>;
  /** The account's journal, most recent first. Never carries the IP. */
  listMyEvents(): Promise<AccountEvent[]>;
}

/**
 * Administration › Connexions: every account's sessions, and what the owner
 * may do about them. Refused to anyone but the owner, by the database.
 */
export interface OwnerRepository {
  /** Accounts with open sessions, and blocked accounts, by address. */
  accounts(): Promise<OwnerAccount[]>;
  /** @throws AccountItemNotFoundError the session is already gone. */
  revokeSession(id: string): Promise<void>;
  /** Signs every session of the account out; how many were closed. */
  revokeAllSessions(userId: string): Promise<number>;
  /** @throws OwnerAccountBlockError the account is the owner's. */
  blockAccount(userId: string, duration: BlockDuration): Promise<void>;
  unblockAccount(userId: string): Promise<void>;
  /** Security incidents, most recent first (Administration › Incidents). */
  incidents(): Promise<SecurityIncident[]>;
  /** @throws AccountItemNotFoundError no such incident. */
  incident(id: number): Promise<IncidentDetail>;
  /** @throws AccountItemNotFoundError no such incident. */
  markIncidentHandled(id: number): Promise<void>;
  /**
   * @throws ServerIpBlockError the IP is one of Boardmate's servers'.
   * @throws OwnIpBlockError the owner is signed in from it.
   */
  blockIp(
    ip: string,
    duration: BlockDuration,
    incidentId: number | null,
  ): Promise<void>;
  unblockIp(ip: string): Promise<void>;
}

/** Aggregate of all repositories, resolved by the active adapter. */
export interface Repositories {
  access: AccessRepository;
  account: AccountRepository;
  players: PlayerRepository;
  boardgames: BoardgameRepository;
  configs: ConfigRepository;
  games: GameRepository;
  feedback: FeedbackRepository;
  extensions: ExtensionRepository;
  faq: FaqRepository;
  audit: AuditRepository;
}
