/**
 * Domain-level repository errors. Adapters translate vendor-specific failures
 * (e.g. Postgres error codes) into these so the UI can react without knowing
 * anything about the backend.
 */

/** A name collides with an existing one (case-insensitive, trimmed). */
export class DuplicateNameError extends Error {
  constructor(message = "Ce nom est déjà pris.") {
    super(message);
    this.name = "DuplicateNameError";
  }
}

/** A player can't be deleted because they've already taken part in a game. */
export class PlayerInUseError extends Error {
  constructor(message = "Ce joueur a déjà participé à une partie.") {
    super(message);
    this.name = "PlayerInUseError";
  }
}

/** A scenario can't be deleted because a played game still refers to it. */
export class ScenarioInUseError extends Error {
  constructor(message = "Ce scénario a déjà été joué.") {
    super(message);
    this.name = "ScenarioInUseError";
  }
}

/** A milestone stays on its game's list: a party has drawn it or given it out. */
export class MilestoneInUseError extends Error {
  constructor(message = "Ce jalon a déjà servi dans une partie.") {
    super(message);
    this.name = "MilestoneInUseError";
  }
}

/** A milestone was claimed by somebody else first — claims are exclusive. */
export class AlreadyClaimedError extends Error {
  constructor(message = "Ce jalon vient d'être pris.") {
    super(message);
    this.name = "AlreadyClaimedError";
  }
}

/**
 * The game was recorded as finished while this screen was still counting —
 * a party ends once, and the first count is the one that stands.
 */
export class AlreadyEndedError extends Error {
  constructor(message = "Cette partie vient d'être terminée.") {
    super(message);
    this.name = "AlreadyEndedError";
  }
}

/**
 * Another phone holds the score form of this party: only the phone counting
 * the points may record them.
 */
export class ScoringLockedError extends Error {
  constructor(
    message = "Un autre joueur est déjà en train de compter les points.",
  ) {
    super(message);
    this.name = "ScoringLockedError";
  }
}

/**
 * The game moved on another phone after this one read it — « Tour précédent »
 * stepped it back, « Tour suivant » was pressed there at the same moment, the
 * party was ended — so the turn this phone was ending is no longer the one on.
 */
export class TurnMovedError extends Error {
  constructor(
    message = "La partie avait déjà changé : cet appui n'a pas compté.",
  ) {
    super(message);
    this.name = "TurnMovedError";
  }
}

/** A boardgame can't be deleted because it already has games. */
export class BoardgameInUseError extends Error {
  constructor(message = "Ce jeu a déjà des parties enregistrées.") {
    super(message);
    this.name = "BoardgameInUseError";
  }
}
