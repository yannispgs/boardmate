import type { BoardgameId } from "./ids";
import type { PhaseSpec } from "./phase";
import type { RoundGoal } from "./round-goal";
import type { TieBreakRule } from "./tie-break";

/**
 * v1 only handles `competitive` games, but the field exists so cooperative /
 * hybrid games can be added later without a schema change.
 */
export type BoardgameKind = "competitive" | "cooperative" | "hybrid";

/**
 * How turns flow:
 * - `sequential`: players take individual turns in seat order (the default —
 *   Catan, Cascadia…). A round is one lap of the table.
 * - `simultaneous`: everyone plays at once each round (Splito). There is no
 *   per-player turn; a round is a single shared turn, and "Tour suivant"
 *   advances the whole round.
 */
export type TurnMode = "sequential" | "simultaneous";

/**
 * The board generators the app ships, named after the game they draw for. A
 * generator is written code — the rules of what a legal board looks like — so a
 * game can only point at one that exists.
 */
export type BoardGeneratorId = "catan";

/** What the board-generator picker offers, in the order it offers them. */
export const BOARD_GENERATORS: ReadonlyArray<{
  id: BoardGeneratorId;
  name: string;
}> = [{ id: "catan", name: "Catan" }];

/**
 * Reads a board generator out of a stored value. Anything the app cannot draw —
 * a generator dropped since, a hand-edited row — is no generator at all rather
 * than a step that would lead nowhere.
 */
export function toBoardGenerator(
  value: string | null,
): BoardGeneratorId | null {
  return BOARD_GENERATORS.some(g => g.id === value)
    ? (value as BoardGeneratorId)
    : null;
}

/**
 * When a reached target actually stops the game:
 * - `immediate` (the default): there and then. Reaching 10 at Catan *is* the
 *   win — the players after you never get to answer.
 * - `roundEnd`: the lap is played out first, so everybody has had the same
 *   number of turns and the players still to come can answer (Splendor). A
 *   player who reaches it on the last seat of the lap ends the game on the
 *   spot: there is nobody left to play.
 */
export type StopTiming = "immediate" | "roundEnd";

/**
 * What **stops** a game, when its own scoring is what stops it:
 * - `scoreTarget`: a score reaching a target ends the game. The target is the
 *   value of the config `field` (e.g. `pointsToWin`), falling back to that
 *   field's default in the boardgame's config template. {@link StopTiming} says
 *   whether it ends immediately or at the end of the lap.
 *
 * `null` — most games — means the scoring stops nothing: the game runs out its
 * rounds, or the table calls it.
 */
export type StopCondition = {
  type: "scoreTarget";
  field: string;
  /** Omitted means `immediate`, which is what every game but Splendor does. */
  timing?: StopTiming;
};

/**
 * Which end of the score range takes the game: the biggest total (Catan,
 * Cascadia, Wingspan) or the smallest (Odin, Skyjo, Papayoo).
 *
 * Deliberately separate from {@link StopCondition}, because *stopping* and
 * *winning* are two questions. Most of the time the answers line up on their
 * own: whoever reaches a target is by definition the highest, so a game that
 * stops on a target and pays the highest needs to say nothing more (Catan).
 * Odin is the one that pulls them apart — reaching 15 ends the game and the
 * player who stayed lowest wins it.
 */
export type WinCondition = { type: "highest" } | { type: "lowest" };

/** One scored line on a final scoresheet (e.g. an animal in Cascadia). */
export interface CategoryDef {
  key: string;
  label: string;
  /**
   * Optional identifying colours (hex), shown as a dot next to the label. One
   * colour → a solid dot; several → an evenly split dot (e.g. Cascadia's
   * two-tone biomes).
   */
  colors?: string[];
  /**
   * Optional pictogram **replacing** the label on the score sheet, the way the
   * printed pad draws its lines instead of writing them out. Names one of the
   * drawings the app ships; anything else reads as no icon at all and the line
   * falls back to its text (see {@link isCategoryIconId}). The sheet carries a
   * legend spelling every icon out, since a drawing alone says nothing to
   * someone who doesn't know the game.
   */
  icon?: string;
  /**
   * Marks a line the game has **already counted**, so it is shown filled in and
   * read-only at the end instead of being asked for again. `stageGoals` sums
   * what each player scored on the end-of-stage goals, entered stage by stage
   * during play (Wingspan's « Objectifs de manche »).
   */
  derived?: "stageGoals";
  /**
   * A reminder shown under the line in a `teams` game only, for a line that
   * counts differently there (Symbiose: the side columns score on the
   * partner's board).
   */
  teamNote?: string;
}

/** A titled group of scored lines (e.g. "Animaux"), for the final scoresheet. */
export interface CategorySubsection {
  label: string;
  categories: CategoryDef[];
  /**
   * When set, each line in this subsection is *ranked* across players and the
   * leaders earn placement points on top of what was entered (e.g. Cascadia's
   * biomes). The array is the award per place, best first — `[3, 1]` means 3 to
   * the 1st, 1 to the 2nd, nothing lower. Ties split the awards of the places
   * they occupy, floored (see {@link rankBonusFor}).
   */
  rankBonus?: number[];
  /**
   * When set, the stats charts offer an extra view splitting *this* subsection's
   * points across its own lines (Cascadia: which animal the points came from).
   * Off by default — a section only earns its own tab when the lines inside it
   * are worth comparing.
   */
  showDetail?: boolean;
  /** A reminder shown under the section in a `teams` game only. */
  teamNote?: string;
}

/**
 * One item of a category scoresheet, self-describing by shape:
 * - `{ label, categories }` → a titled **subsection** of lines.
 * - `{ label, key }` → a **standalone** scored line (e.g. Cascadia's pine cones).
 */
export type ScoreSheetItem = CategorySubsection | CategoryDef;

/** One zone of a {@link ScoreGrid}: side-by-side columns adding up to a line. */
export interface ScoreGridZone {
  /** The sheet line the zone's cells add up to. */
  category: string;
  /** How many columns of cards the zone spans. */
  columns: number;
}

/**
 * A category sheet laid out the way the cards lie on the table — Symbiose's
 * mare, 2 rows of 4 cards: one cell per card, the cells of each zone adding up
 * to its sheet line. Only the lines are recorded, so a game keeps its stats
 * whether its parties were counted card by card or line by line.
 */
export interface ScoreGrid {
  rows: number;
  /** The zones, left to right. */
  zones: ScoreGridZone[];
}

/**
 * How a boardgame is scored — inherent to the game, authored per boardgame.
 * `null` on the boardgame means the game isn't scored (pick the winner by hand).
 * `timing`: `live` = a running score during play (auto-ends when a threshold is
 * reached) ; `final` = entered at the end. `entry`: `total` = one total per
 * player ; `categories` = a per-category scoresheet summed into the total (the
 * `sheet` describes it) ; `pairs` = the players sit in a circle and each pile
 * of points is shared by two neighbours, a player's total being the product of
 * the two flanking his seat (Splito — see {@link scorePiles}).
 */
export interface ScoringSpec {
  timing: "final" | "live";
  entry: "total" | "categories" | "pairs";
  /**
   * What ends the game, when the scoring is what ends it. Omitted / `null` for
   * a game the rounds or the table stop (see {@link StopCondition}).
   */
  stopCondition?: StopCondition | null;
  winCondition: WinCondition;
  /**
   * Whether a score can go below zero. Defaults to `false` (positive-only, e.g.
   * Catan): the live −/+ control then floors at {@link minScore}. Set `true` for
   * games where a running total can be negative (some card games).
   */
  allowNegative?: boolean;
  /**
   * The score every player starts a live game at (Catan: 2, so nobody is left
   * unscored). Defaults to `0`. Ignored for `final` timing, where scores are
   * entered at the end.
   */
  startScore?: number;
  /**
   * The lowest a score may reach (Catan: 2 — you can't drop below your starting
   * settlements). Defaults to `0`. Overridden by {@link allowNegative}, which
   * removes the floor entirely. May differ from {@link startScore} for a game
   * that starts above its floor.
   */
  minScore?: number;
  /** The scoresheet, present when `entry` is `categories`. */
  sheet?: ScoreSheetItem[];
  /**
   * The sheet laid out as the cards lie (Symbiose), each player's cards counted
   * one by one. Omitted for a sheet counted line by line.
   */
  grid?: ScoreGrid;
  /**
   * The points the whole table always shares out — Papayoo: 250, the twenty
   * payoos (1 + 2 + … + 20 = 210) plus the papayoo card (40). Every one of them
   * ends up in somebody's pile whatever the number of players, so final scores
   * adding up to anything else have been misheard and the form refuses them.
   * Omitted for a game whose totals answer to nothing (most of them).
   */
  totalSum?: number | null;
  /**
   * The game's own secondary rules, applied in order to separate players tied
   * on the final score. Omitted / empty means the rulebook has none: a tie is a
   * shared victory. See {@link resolveTieBreak}.
   */
  tieBreak?: TieBreakRule[];
  /**
   * Whether this game's scores only compare between tables of the same size.
   * Papayoo shares out 250 points whoever is playing, so the average falls from
   * 83 at three players to 31 at eight: a best score read across every table
   * would only ever name the biggest one. Defaults to `false` — most games'
   * totals barely move with the seat count, and pooling them widens the sample.
   */
  playerCountSensitive?: boolean;
  /**
   * Whether a single score is worth **crowning** on this game — the `PB` / `WR`
   * marks, and nothing else. Defaults to `true`. Set `false` where one figure
   * owes more to the draw than to the play, for either of two reasons:
   *
   * - the setup decides it — Catan's total depends on the scenario, so its
   *   « record » would only ever mark the most generous map;
   * - luck decides it — a Papayoo hand can be finished at nought by a table
   *   playing at random and holding the right cards, and Odin is the same. Over
   *   one party that is a lucky deal, not a performance.
   *
   * A **race** needs no flag: a game that stops when somebody reaches a score
   * target already says everything this one would (`tracksScoreRecord`). Set it
   * only where the shape of the game doesn't give the reason away.
   *
   * It does **not** silence what a game's history says in aggregate: the
   * average total, the share of parties finished at nought, and the quartile
   * the evening's facts read (see `comparableScores`) all stay. Those are the
   * figures that survive a long run, which is exactly what the luck-driven
   * games have instead of a record.
   */
  trackRecords?: boolean;
  /**
   * Records this game keeps on top of the usual ones, each a figure the game
   * itself makes worth comparing (Phase 10):
   * - `heaviestStage`: the most points anyone took in a single manche;
   * - `lowestWin`: the smallest total anyone won a party with;
   * - `worstStage`: the lowest a single manche ever went (Luz: −50);
   * - `betsWon`: the most bets won in one party (Luz: 4 is a perfect game);
   * - `betStreak`: the longest run of bets won in a row, party after party.
   * Absent on every other game.
   */
  extraRecords?: ExtraRecord[];
}

/** A record a game opts into on top of the score and speed ones. */
export type ExtraRecord =
  "heaviestStage" | "lowestWin" | "worstStage" | "betsWon" | "betStreak";

/**
 * A game played in stages bigger than the lap of the table, and what its
 * rulebook calls one — Terraforming Mars' « Génération », Wingspan's
 * « Manche ». `label` is the progress label shown during play; `null` on the
 * boardgame means plain laps and nothing else, as most games are.
 *
 * `advance` is what *closes* a stage, and the three are genuinely different
 * games:
 * - `pass`: players step out one by one and the stage ends when the last one
 *   does, so the turns inside it are unequal and impossible to foresee.
 * - `schedule`: the stage lasts a counted number of laps; everyone still plays
 *   exactly once per lap, and the end is known before anyone sits down.
 * - `manual`: the table closes the stage itself, whenever the cards say so
 *   (Odin: someone empties his hand). Nothing counts the turns inside it and
 *   nobody knows how many stages the game will run, so such a stage is the
 *   game's only unit of progress — and the points entered as it closes are the
 *   game's own scores, summed as the stages go by.
 */
export type StageAdvance = "pass" | "schedule" | "manual";

/**
 * A ladder every player climbs on his own, one rung per manche at most — Phase
 * 10's ten phases. It is what decides the game: the first to clear the top rung
 * wins it, and the points only separate players who clear it in the same
 * manche.
 *
 * Reference data, written by migration: the rungs are the rulebook.
 */
export interface StageLadder {
  /** What one rung is called (« Phase »). */
  label: string;
  /** What each rung asks for, bottom first. Its length is the top. */
  steps: string[];
  /**
   * The least a manche can cost a player who did not lay his rung down — he
   * still holds his whole hand (Phase 10: ten cards at 5 at the least, 50).
   * Omitted when nothing is known of the hand.
   */
  unclearedMin?: number;
  /**
   * The boolean config field turning on the variant where everybody climbs one
   * rung every manche, cleared or not, and the game stops once every rung has
   * been played — the lowest score then wins.
   */
  fixedKey?: string;
}

/**
 * How a manche is scored on a bet (Luz): each player bets on his tricks and
 * may hedge with a safety token; a won bet pays `win` × the manche's number —
 * `hedgedWin` × it when hedged — and a lost one costs `missPerTrick` for every
 * trick off, up to `tricks` of them. Reference data, written by migration.
 */
export interface StageBet {
  win: number;
  hedgedWin: number;
  missPerTrick: number;
  /** Tricks in a manche — the most a bet can be off by. */
  tricks: number;
  /** What the hedge is called at the table (« Jeton Sécurité »). */
  hedgeLabel: string;
}

export interface StageSpec {
  label: string;
  advance: StageAdvance;
  /**
   * Laps per stage for a `schedule` game, in order (Wingspan: `[8, 7, 6, 5]`).
   * The **base** calendar only: what a game actually plays is settled at setup,
   * since a goal tile can lengthen the stages that follow it (see
   * `RoundGoal.extraTurn`), and is then recorded per game.
   */
  schedule?: number[];
  /**
   * The most one player can score on a single stage, when the rules cap it —
   * Odin: 9, the hand you are dealt. You lay at least one card and take at most
   * one back, so a hand never grows and nine is everything you could still be
   * holding. Omitted when nothing caps a stage.
   */
  maxPoints?: number;
  /**
   * The step a manche's points come in, when the cards are all worth a
   * multiple of it — Phase 10: 5. The arrows of the entry move by it, a total
   * off it is a miscount, and the stats bar the costs by it. Omitted means 1.
   */
  pointsStep?: number;
  /** The rungs each player climbs, for a game won by climbing (Phase 10). */
  ladder?: StageLadder;
  /**
   * How many manches the game lasts, when the rules fix it (Luz: 4) — the game
   * stops once the last one is written down.
   */
  count?: number;
  /**
   * A `pass` game played as one single generation, which is the game itself
   * (Everdell: each player passes in autumn, and the game is over once the last
   * one has). Passing takes a player out of the game for good, the last pass
   * stops it for the points, and each player's turns are numbered on their own
   * — the rounds of a table nobody goes round in step any more.
   */
  single?: boolean;
  /**
   * The seasons each player goes through at their own pace, in order
   * (Everdell: Hiver to Automne). Which one a player is in is kept on their
   * seat; they open the next one as they end a turn, and may only pass in the
   * last. Omitted for a game with none.
   */
  seasons?: string[];
  /** How a manche is scored on a bet, for a game played on bets (Luz). */
  bet?: StageBet;
}

/** One claimable milestone: what it is called and what it takes to claim it. */
export interface Milestone {
  key: string;
  label: string;
  /** The rulebook's condition, read at the table before claiming. */
  hint: string;
  /**
   * Optional pictogram shown **beside** the name — not instead of it, unlike a
   * scored line: five milestones are told apart at a glance by their drawing,
   * but the name is what somebody says out loud when he takes one. Names one of
   * the drawings the app ships; anything else reads as no icon at all (see
   * {@link isCategoryIconId}).
   */
  icon?: string;
  /**
   * Optional colour for that drawing (`#rgb` / `#rrggbb`), so five line drawings
   * are told apart by more than their shape at 28 pixels. Anything else is
   * ignored and the drawing takes the panel's own colour — the icons stay
   * single-colour either way, which is what lets them sit on a dark background
   * without a second set.
   */
  color?: string;
  /** What this one is worth, when it is not the spec's own `points`. */
  points?: number;
  /**
   * One of those a party draws a few of (Everdell's special events), rather
   * than one offered every time.
   */
  drawn?: boolean;
}

/**
 * Milestones a player claims **during** the game, first come first served, each
 * worth a fixed number of points to whoever took it (Terraforming Mars: 5 of
 * them offered, 3 claimable, 5 VP each).
 *
 * It is a catalogue rather than code because it is not stable — Venus Next adds
 * a sixth, and the Hellas and Elysium boards replace all five.
 *
 * `null` means the game has none, which is every game but one today.
 */
export interface MilestoneSpec {
  /** What the rulebook calls one, singular (« Jalon »). */
  label: string;
  /** Points a claimed milestone is worth its claimer. */
  points: number;
  /** How many of the catalogue one game may claim in total. */
  max: number;
  /**
   * How many of the `drawn` entries a party plays with (Everdell: 4). Omitted
   * for a game that offers its whole catalogue every time.
   */
  draw?: number;
  /** The scoresheet line the claims fill in, by `ScoreSheetItem` key. */
  scoreKey: string;
  catalogue: Milestone[];
}

/** One of the camps a party can be won by (the adventurers, or Cerbère). */
export interface EndCamp {
  key: string;
  /** What the table taps when asked which camp won. */
  label: string;
  /** What the end screen announces: « Victoire des Cerbères ». */
  title: string;
  /**
   * This camp can win with nobody in it, and the whole table then loses
   * (Cerbère, when the first capture already ends the party). Omitted for a
   * camp that only wins through its players.
   */
  mayBeEmpty?: boolean;
  /** What to remind the table of while it names each fate under this camp. */
  hint?: string;
}

/** How a party ended for one player. */
export interface EndFate {
  key: string;
  label: string;
  /** The camp a player who met this fate ended in, `null` for none. */
  camp: string | null;
  /** Offered only when its camp has won; omitted for a fate always offered. */
  onlyIfWon?: boolean;
  /**
   * What the end screen teases such a player with, one text of these per
   * party, `{name}` standing for the player. Omitted for a fate told plainly.
   */
  teases?: string[];
}

/**
 * A party won by a camp rather than by a player, where a player may have
 * changed camp on the way (Cerbère): which camps there are, and the fates a
 * player can meet. The winners are the players whose fate belongs to the
 * winning camp — often several, sometimes none.
 */
export interface EndCampsSpec {
  camps: EndCamp[];
  fates: EndFate[];
}

/**
 * One table this game can be played in teams at: `players` seats split into
 * `teams` teams of `players / teams` each. `alternateSeats` seats the teams
 * turn about (A B A B), so no partner plays right after another.
 *
 * The three optional keys are left out when they do not apply, so a format
 * that needs none reads as it always did.
 */
export interface TeamFormat {
  players: number;
  teams: number;
  alternateSeats: boolean;
  /** The format holds from `players` up to this many seats (Code Names: 12). */
  maxPlayers?: number;
  /**
   * Teams of any size, two players at the least (Code Names at five: two
   * against three). Never with `alternateSeats`: lopsided teams can't be seated
   * turn about.
   */
  uneven?: boolean;
  /** Always in teams at these tables: no « Classique » to choose. */
  teamsOnly?: boolean;
}

/**
 * Dice this game rolls, when roll tracking is enabled. `count` dice of `sides`
 * faces each, summed — so a roll ranges `count`..`count * sides` (Catan: 2 × d6
 * → 2–12). `null` on the boardgame means no dice tracking.
 */
export interface DiceSpec {
  count: number;
  sides: number;
}

export interface Boardgame {
  id: BoardgameId;
  name: string;
  /** Public URL of the logo stored in Supabase Storage, or null. */
  logoUrl: string | null;
  /** Hard limits allowed by the box. */
  minPlayers: number | null;
  maxPlayers: number | null;
  /** Recommended ("sweet spot") range, e.g. 2-8 allowed but best at 3-4. */
  recMinPlayers: number | null;
  recMaxPlayers: number | null;
  kind: BoardgameKind;
  /** Sequential turns (default) or everyone-plays-at-once (Splito). */
  turnMode: TurnMode;
  /**
   * Whether the app runs a clock on this game's turns. True for almost every
   * game. False for the ones a turn goes by too fast to time — a trick-taking
   * card game (Papayoo), or a game counted manche by manche where the table,
   * not the app, decides when to move on (Odin): there the countdown would time
   * a card being laid down, which measures nothing. Such a game shows no
   * play block and records no turn, so every per-turn figure is absent rather
   * than zero.
   */
  timed: boolean;
  /**
   * Whether the finished party's screen offers to deal the next one — same
   * players, same seats, same config, in the same session. True for the games a
   * party of which is one short deal (Papayoo): walking back through the
   * new-game funnel between two of them takes longer than the deal itself.
   * False by default — anything longer is worth going back through the funnel
   * for, if only to change the seats.
   */
  chainable: boolean;
  avgDurationMin: number | null;
  tags: string[];
  /** How the game is scored, or `null` when it isn't. */
  scoring: ScoringSpec | null;
  /**
   * Fixed number of rounds after which the game ends automatically (e.g.
   * Cascadia's 20), or `null` for an open-ended game (ends by threshold or by
   * hand).
   */
  roundLimit: number | null;
  /**
   * The tour count for a given number of players, where it differs with the
   * table (`{ 2: 10, 3: 9 }`); a number absent from it plays `roundLimit`.
   * Read through `roundLimitFor`, never on its own.
   */
  roundLimitByPlayers: Readonly<Record<number, number>>;
  /** Dice for in-game roll tracking (Catan), or `null` when not tracked. */
  dice: DiceSpec | null;
  /**
   * How this game is played in generations, or `null` for a game turning in
   * plain laps. Reference data, authored in migrations — the boardgame editor
   * doesn't offer it, because it changes how turns rotate.
   */
  stages: StageSpec | null;
  /**
   * The phases one stage is played in, in play order, or `null` for a game
   * whose stage is one undifferentiated block — which is every game but
   * Terraforming Mars and L'Île des Chats. Reference data, authored in
   * migrations for the same reason as `stages`: it is the rulebook, not a
   * preference. See {@link PhaseSpec}.
   */
  phases: PhaseSpec[] | null;
  /**
   * The milestones this game offers, or `null` when it offers none. Reference
   * data, authored in migrations — the boardgame editor doesn't offer it, for
   * the same reason as `stages`: it is the rulebook, not a preference.
   */
  milestones: MilestoneSpec | null;
  /**
   * The camps this game is won by, or `null` for a game won by players.
   * Reference data, authored in migrations — the boardgame editor doesn't offer
   * it, for the same reason as `stages`.
   */
  endCamps: EndCampsSpec | null;
  /**
   * The end-of-stage goal tiles this game can be set up with (Wingspan). Empty
   * for every game played without stages; extensions add their own tiles to it.
   */
  roundGoals: RoundGoal[];
  /**
   * Whether the stats should break results down by turn order — first / middle
   * / last to play — for games where playing order matters (Catan). Off by
   * default.
   */
  trackSeatStats: boolean;
  /**
   * Whether a game can end mid-lap, leaving some players one turn short of the
   * others (Forêt Mixte stops the moment the third winter card is drawn). Turns
   * on a points-per-turn reading on the end-of-game stats; purely informative,
   * it never touches the winner, the ranking or the tie-break.
   */
  turnCountVaries: boolean;
  /**
   * The generator that draws a board for this game, offered as a step of the
   * new-game funnel; `null` for a game played on no generated board.
   */
  boardGenerator: BoardGeneratorId | null;
  /**
   * The tables this game can be played in teams at, or `null` for a game never
   * played in teams — which is most of them.
   */
  teamFormats: TeamFormat[] | null;
  /**
   * When false, the boardgame is hidden from selection lists but kept in the
   * database. Deactivate (instead of delete) once it has games, to preserve
   * history.
   */
  isActive: boolean;
  /**
   * True once at least one game has been played with this boardgame. Such a
   * boardgame can no longer be deleted (only deactivated), so the UI confirms
   * before hiding it.
   */
  hasGames: boolean;
  createdAt: string;
}

export interface NewBoardgame {
  name: string;
  logoUrl?: string | null;
  minPlayers?: number | null;
  maxPlayers?: number | null;
  recMinPlayers?: number | null;
  recMaxPlayers?: number | null;
  kind?: BoardgameKind;
  turnMode?: TurnMode;
  /**
   * Whether the app runs a clock on this game's turns. Defaults to `true`,
   * which is what almost every game wants — see {@link Boardgame.timed}.
   */
  timed?: boolean;
  /**
   * Whether a finished party offers to deal the next one. Defaults to `false` —
   * see {@link Boardgame.chainable}.
   */
  chainable?: boolean;
  avgDurationMin?: number | null;
  tags?: string[];
  /** How the game is scored, or `null` when it isn't. */
  scoring?: ScoringSpec | null;
  /** Fixed number of rounds after which the game ends, or `null`. */
  roundLimit?: number | null;
  /** Tour counts per number of players — see {@link Boardgame.roundLimitByPlayers}. */
  roundLimitByPlayers?: Readonly<Record<number, number>>;
  /** Dice for in-game roll tracking, or `null`. */
  dice?: DiceSpec | null;
  /** Break the stats down by turn order (first / middle / last). */
  trackSeatStats?: boolean;
  /** Players may not all get the same number of turns (random end trigger). */
  turnCountVaries?: boolean;
  /** The generator that draws this game's board, or `null` for none. */
  boardGenerator?: BoardGeneratorId | null;
  /** The tables it plays in teams at, or `null` — see {@link Boardgame.teamFormats}. */
  teamFormats?: TeamFormat[] | null;
  /**
   * The phases of a stage. Only ever written to change their clocks — the rest
   * is the rulebook's, laid down by migration; build it with `withPhaseClocks`
   * so nothing the editor does not show is lost.
   */
  phases?: PhaseSpec[] | null;
  /**
   * The game's manches. Only ever written to rename them or change how many a
   * fixed game lasts — the rest is the rulebook's; build it with
   * `withStageSettings` so nothing the editor does not show is lost.
   */
  stages?: StageSpec | null;
}

export type BoardgameUpdate = Partial<NewBoardgame>;
