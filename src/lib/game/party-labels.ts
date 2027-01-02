/**
 * What each of a party's figures is called on screen, in the words of the game
 * it was played on.
 *
 * Lives here rather than beside the panel because two of the names are no longer
 * constants: a game that turns in generations does not count « tours », and on a
 * game played in phases half the figures describe one phase rather than the
 * evening. Both are read off the boardgame, so a box that calls its stage
 * « Manche » or takes its turns in a phase called « Actions » brings its own
 * wording instead of being special-cased.
 *
 * Pure: no vendor types, unit-tested.
 */

import type { StatRank } from "./figure-standing";
import { formatDuration } from "./format-time";
import type { PartyFigureKey } from "./party-figures";
import type { ScoreFigureKey } from "./party-scores";

/** The words one game lends the figures of its own parties. */
export interface PartyNaming {
  /**
   * What the game calls one unit of progress, singular — « Tour » for a game
   * turning in plain laps, « Génération » for Terraforming Mars.
   */
  roundLabel: string;
  /**
   * The phase the turns are taken in, when the game is played in phases —
   * « Projets ». `null` for every game whose stage is one block, and the only
   * thing that tells the two turn averages apart from the party's own time.
   */
  turnPhaseLabel: string | null;
}

/** A game turning in plain laps, which is what almost all of them do. */
export const PLAIN_NAMING: PartyNaming = {
  roundLabel: "Tour",
  turnPhaseLabel: null,
};

/**
 * The fixed half of the names.
 *
 * ⚠️ **« Tour moyen » is one player's turn, here as in the « Les joueurs » tab.**
 * The lap of the table is « Tour de table ». The two used to share the first
 * name across the two halves of this one screen, which made the only pair of
 * figures a reader might confuse the one pair the app called the same thing.
 */
const LABELS: Record<PartyFigureKey, string> = {
  playTime: "Temps de jeu",
  rounds: "Tours",
  avgRound: "Tour de table",
  avgTurn: "Tour moyen",
  overtime: "Dépassement",
};

/** The two figures the turn log alone can measure, and therefore the two a
 *  phased game has to qualify: they price the turn-taking phase, not the party. */
const TURN_PHASE_KEYS = new Set<PartyFigureKey>(["avgRound", "avgTurn"]);

export function partyLabel(key: PartyFigureKey, naming: PartyNaming): string {
  // « Tours 14 » on a Terraforming Mars names something nobody at that table
  // would recognise; the count is generations, so the tile says so.
  if (key === "rounds") {
    return `${naming.roundLabel}s`;
  }

  if (naming.turnPhaseLabel !== null && TURN_PHASE_KEYS.has(key)) {
    return `${LABELS[key]} — ${naming.turnPhaseLabel}`;
  }

  return LABELS[key];
}

/** One figure, written the way its own measure is spoken. */
export function partyValue(key: PartyFigureKey, value: number): string {
  if (key === "rounds") {
    return String(value);
  }

  return formatDuration(Math.round(value));
}

export const SCORE_LABELS: Record<ScoreFigureKey, string> = {
  lowestScore: "Score le plus bas",
  highestScore: "Score le plus haut",
  scoreRange: "Étendue",
  meanScore: "Score moyen",
};

/** The two ends of a figure's scale, as a rank names them. */
interface Ends {
  top: string;
  bottom: string;
  /** « la » for a figure named in the feminine, « le » otherwise. */
  article?: "la";
}

const HIGH_LOW: Ends = { top: "plus haut", bottom: "plus bas" };
const LONG_SHORT: Ends = { top: "plus long", bottom: "plus court" };

const ENDS: Record<PartyFigureKey | ScoreFigureKey, Ends> = {
  lowestScore: HIGH_LOW,
  highestScore: HIGH_LOW,
  scoreRange: { top: "plus large", bottom: "plus serrée", article: "la" },
  meanScore: HIGH_LOW,
  playTime: LONG_SHORT,
  rounds: { top: "plus élevé", bottom: "plus bas" },
  avgRound: LONG_SHORT,
  avgTurn: LONG_SHORT,
  overtime: LONG_SHORT,
};

/**
 * A rank in words — « 3ᵉ plus haut sur 12 » — without a word on whether that
 * is a good thing.
 */
export function rankText(
  key: PartyFigureKey | ScoreFigureKey,
  rank: StatRank,
): string {
  // « autres » and not « précédentes »: a party reopened from the history is
  // also read against the ones played after it.
  if (rank.end === "level") {
    return rank.total === 2
      ? "comme l'autre"
      : `comme les ${rank.total - 1} autres`;
  }

  const { article = "le", ...words } = ENDS[key];
  const place = rank.place === 1 ? article : `${rank.place}ᵉ`;

  return `${place} ${words[rank.end]} sur\u00a0${rank.total}`;
}
