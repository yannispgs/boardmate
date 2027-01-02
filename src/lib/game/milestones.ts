import type {
  Milestone,
  MilestoneClaim,
  MilestoneSpec,
  PlayerId,
} from "@/lib/domain";
import { slugFrom } from "@/lib/domain/slug";

import { type CategoryIconId, isCategoryIconId } from "./category-icons";
import { normalizeSearch } from "./player-search";

/** A milestone as the panel shows it: its name, and who has it if anyone. */
export interface MilestoneRow {
  key: string;
  label: string;
  hint: string;
  /** The drawing shown beside the name, `null` when it reads as text alone. */
  icon: CategoryIconId | null;
  /** The drawing's colour, `null` to leave it the panel's own. */
  color: string | null;
  /** What it is worth: as its holder's claim says, else as the catalogue does. */
  points: number;
  /** One of those drawn for this party, whose points its claim may change. */
  drawn: boolean;
  /** Who took it, or `null` while it is still free. */
  claimedBy: PlayerId | null;
  /**
   * Whether it can be taken right now. False once somebody has it, and false
   * for every free one after the game has claimed its last.
   */
  open: boolean;
}

/**
 * What a party offers: the whole catalogue, save the drawn entries it did not
 * draw. One that is claimed stays listed whatever the draw says. A game that
 * draws nothing (Terraforming Mars) gets its spec back untouched.
 */
export function offeredMilestones(
  spec: MilestoneSpec,
  draw: string[],
  claims: MilestoneClaim[],
): MilestoneSpec {
  if (spec.draw === undefined) {
    return spec;
  }

  const onTable = new Set([...draw, ...claims.map(c => c.milestoneKey)]);
  const catalogue = spec.catalogue.filter(
    m => m.drawn !== true || onTable.has(m.key),
  );

  return { ...spec, catalogue, max: Math.min(spec.max, catalogue.length) };
}

/** One drawn milestone as the picker lists it. */
export interface DrawChoice {
  key: string;
  label: string;
  hint: string;
  points: number;
  /** On the table this party. */
  picked: boolean;
  /** Somebody holds it: it cannot be taken off the table. */
  claimed: boolean;
  /** Ticking it, or unticking it, is possible right now. */
  open: boolean;
}

/**
 * Every milestone this party could draw, by name — the list grows with every
 * game played, and is looked up rather than read through.
 */
export function drawChoices(
  spec: MilestoneSpec,
  draw: string[],
  claims: MilestoneClaim[],
): DrawChoice[] {
  const full = draw.length >= (spec.draw ?? 0);

  return spec.catalogue
    .filter(m => m.drawn === true)
    .map(m => {
      const picked = draw.includes(m.key);
      const claimed = claims.some(c => c.milestoneKey === m.key);

      return {
        key: m.key,
        label: m.label,
        hint: m.hint,
        points: m.points ?? spec.points,
        picked,
        claimed,
        open: picked ? !claimed : !full,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
}

/** What the key of a milestone typed in by the table starts with. */
const DRAWN_PREFIX = "special-";

/** What the table types of a drawn milestone. */
export interface TypedMilestone {
  label: string;
  hint: string;
  points: number;
}

/** The milestone as the list keeps it: what was typed, trimmed, and its key. */
export type DrawnMilestone = TypedMilestone & Pick<Milestone, "key">;

/**
 * What is wrong with a name typed in, or null: nothing to file it under, or
 * the name of another milestone of the list, spelling aside. `own` is the key
 * of the one being renamed, which may keep its name.
 */
export function nameIssue(
  label: string,
  catalogue: Milestone[],
  own: string | null = null,
): "empty" | "taken" | null {
  const slug = slugFrom(label);

  if (slug === "") {
    return "empty";
  }

  return catalogue.some(m => m.key !== own && slugFrom(m.label) === slug)
    ? "taken"
    : null;
}

/**
 * The catalogue entry for a milestone typed in by the table, whose name has no
 * issue (see `nameIssue`). The key comes from the name, which is what makes the
 * same one typed on two phones one and the same. A number is added when the key
 * went to a milestone renamed since: its key stayed.
 */
export function drawnMilestone(
  typed: TypedMilestone,
  catalogue: Milestone[],
): DrawnMilestone {
  const key = `${DRAWN_PREFIX}${slugFrom(typed.label)}`;
  const keys = new Set(catalogue.map(m => m.key));
  let free = key;
  let n = 2;

  while (keys.has(free)) {
    free = `${key}-${n}`;
    n += 1;
  }

  return { key: free, ...trimmed(typed) };
}

/** What was typed, without the spaces around it. */
export function trimmed(typed: TypedMilestone): TypedMilestone {
  return {
    label: typed.label.trim(),
    hint: typed.hint.trim(),
    points: typed.points,
  };
}

/** How a game's word for a milestone is used in a sentence. */
export interface MilestoneWords {
  /** « jalon » */
  one: string;
  /** « le jalon », « l'événement » */
  the: string;
  /** « ce jalon », « cet événement » */
  this: string;
}

/** The sentence forms of « Jalon » or « Événement ». Masculine, both of them. */
export function milestoneWords(label: string): MilestoneWords {
  const one = label.toLowerCase();
  const elided = /^[aeiouy]/.test(normalizeSearch(one));

  return {
    one,
    the: elided ? `l'${one}` : `le ${one}`,
    this: elided ? `cet ${one}` : `ce ${one}`,
  };
}

/**
 * The milestone row of the board, as it stands: every milestone the game
 * offers, in catalogue order, each with its claimer and whether it is still
 * open.
 *
 * The catalogue order is the rulebook's, deliberately — the panel is read
 * against the physical board, and re-sorting it (taken first, say) would make
 * the two disagree.
 */
export function milestoneRows(
  spec: MilestoneSpec,
  claims: MilestoneClaim[],
): MilestoneRow[] {
  const claimOf = new Map(claims.map(c => [c.milestoneKey, c]));
  const full = claims.length >= spec.max;

  return spec.catalogue.map(milestone => {
    const claim = claimOf.get(milestone.key);
    const taken = claim?.playerId ?? null;

    return {
      key: milestone.key,
      label: milestone.label,
      hint: milestone.hint,
      icon: isCategoryIconId(milestone.icon) ? milestone.icon : null,
      color: hexColor(milestone.color),
      points: claim?.points ?? milestone.points ?? spec.points,
      drawn: milestone.drawn === true,
      claimedBy: taken,
      open: taken === null && !full,
    };
  });
}

/**
 * A colour the panel may hand to `style`, or `null`. The catalogue lives in
 * JSONB, so it holds whatever a hand-edited row put there; only a plain hex gets
 * through, and anything else falls back to the panel's own colour instead of
 * reaching the DOM.
 */
function hexColor(value: string | undefined): string | null {
  return value !== undefined && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
    ? value
    : null;
}

/** How many more the game may claim before the last one is gone. */
export function milestonesLeft(
  spec: MilestoneSpec,
  claims: MilestoneClaim[],
): number {
  return Math.max(0, spec.max - claims.length);
}

/**
 * The points each player has earned from milestones, keyed by player. Only
 * players holding at least one appear — a player with none has nothing to write
 * on the sheet, which is not the same as writing a zero.
 */
export function milestonePoints(
  spec: MilestoneSpec,
  claims: MilestoneClaim[],
): Map<PlayerId, number> {
  const points = new Map<PlayerId, number>();
  const listed = new Map(spec.catalogue.map(m => [m.key, m.points]));

  for (const claim of claims) {
    const worth = claim.points ?? listed.get(claim.milestoneKey) ?? spec.points;

    points.set(claim.playerId, (points.get(claim.playerId) ?? 0) + worth);
  }

  return points;
}

/**
 * The end-of-game scoresheet, pre-filled with what the milestone panel already
 * knows: the claimers' line, and nobody else's.
 *
 * Returned in the grid's own raw shape — player, then field, then the typed
 * text — so the sheet opens on it and every cell stays editable. A milestone
 * nobody thought to record during the game is simply not there, and is typed in
 * by hand like before.
 */
export function milestonePrefill(
  spec: MilestoneSpec,
  claims: MilestoneClaim[],
): Record<string, Record<string, string>> {
  const prefill: Record<string, Record<string, string>> = {};

  for (const [playerId, points] of milestonePoints(spec, claims)) {
    prefill[playerId] = { [spec.scoreKey]: String(points) };
  }

  return prefill;
}
