import { timeIndexColor } from "@/lib/game/colors";
import { formatDuration } from "@/lib/game/format-time";
import type {
  MeasureKey,
  RecapMeasure,
  RecapWhose,
} from "@/lib/game/player-recap";
import type { Standing, Tone } from "@/lib/game/recap-spread";
import { standing, standingTone } from "@/lib/game/recap-spread";

/** What each measure is called on screen, in the order they are read in. */
const LABELS: Record<MeasureKey, string> = {
  score: "Score",
  placement: "Position",
  timeShare: "Part du temps",
  avgTurn: "Tour moyen",
  speed: "Rapidité",
};

export function measureLabel(key: MeasureKey): string {
  return LABELS[key];
}

/** One figure, written the way its own measure is spoken. */
export function measureValue(key: MeasureKey, value: number): string {
  switch (key) {
    case "score":
      return `${Math.round(value)} pts`;
    case "placement":
      return String(Math.round(value));
    case "timeShare":
      return String(Math.round(value));
    case "avgTurn":
      return formatDuration(Math.round(value));
    default:
      return `${value} tours`;
  }
}

/**
 * The colour a figure is written in, or null when it is written in the text
 * colour like everything else.
 *
 * Only the time index has one, and only because it is the one measure here that
 * means something on its own: 100 is the share the table would give everybody,
 * whoever is playing and whatever the game. Every other figure on this card —
 * a score, a turn length — is a number until it is placed against the player's
 * own history, which is the sentence beside it and the bar below it.
 *
 * That is also why colouring it is not the « never placed » rule being broken:
 * the index is still never ranked against his other parties, it is read against
 * the fair share.
 */
export function measureValueColor(
  key: MeasureKey,
  value: number,
): string | null {
  return key === "timeShare" ? timeIndexColor(value) : null;
}

/**
 * A word on what the figure is, for the reader who has never seen it — the
 * three that need one. « Position » is an index, not a score, and it runs
 * **down**; « Rapidité » is only ever read on a victory; « Part du temps » is an
 * index too, and the one measure whose bar carries a shaded zone.
 *
 * The wording of the last one is deliberately the same as the Statistiques
 * page's {@link ../../../../stats/_components/TimeIndexInfo.TimeIndexInfo}: it
 * is the same figure under the same name, and two explanations of one index is
 * how they start drifting apart.
 */
export function measureHint(
  key: MeasureKey,
  whose: RecapWhose = "self",
): string | null {
  if (key === "placement") {
    return "0 = premier, 100 = dernier. La barre garde le bon côté à droite, comme les autres.";
  }

  if (key === "speed") {
    return whose === "self"
      ? "Tours joués pour atteindre l'objectif, sur tes victoires au même objectif."
      : "Tours joués pour atteindre l'objectif, sur les victoires de tous les joueurs au même objectif.";
  }

  if (key === "timeShare") {
    return "Indice normalisé par nombre de joueurs : 100 = la part attendue (une répartition égale du temps de la table). En dessous = plus rapide, au-dessus = plus lent. Le chiffre se colore avec l'indice : vert à 60 et en dessous, blanc à 100, rouge à 160 et au-delà. La zone teintée de la barre commence à 100 et rougit jusqu'à ce même 160, le seuil à partir duquel le jeu considère que tu monopolises la table.";
  }

  return null;
}

/** « 3ᵉ », « 1ʳᵉ » — feminine, because what is being ranked is a « partie ». */
function ordinal(rank: number): string {
  return rank === 1 ? "1ʳᵉ" : `${rank}ᵉ`;
}

/** A standing, said and coloured: the two things the reader gets at once. */
export interface MeasureStanding {
  text: string;
  tone: Tone;
}

/** A run of identical figures, said as one: « comme ses 3 autres ». */
function sameAs(others: number, own: boolean): string {
  if (others === 1) {
    return own ? "comme sa précédente" : "comme la précédente";
  }

  return own ? `comme ses ${others} autres` : `comme les ${others} autres`;
}

/**
 * The same sentence, said the way {@link standing} classified it — « sa » when
 * the bar reads his own parties, « la » when it reads everybody's: the best
 * among everybody's is not his to claim, even on a bar he happens to fill alone.
 */
function say(where: Standing, own: boolean): string {
  switch (where.kind) {
    case "best":
      return own ? "sa meilleure" : "la meilleure";
    case "worst":
      return own ? "sa pire" : "la pire";
    case "rank":
      return `${ordinal(where.rank)} sur ${where.total}`;
    case "same":
      return sameAs(where.others, own);
    default:
      return `top ${where.percent} %`;
  }
}

/**
 * Where this party stands, in words and in a colour — or null when the measure
 * has no good end. A share of the table's time is a fact about a party, so it is
 * shown and never placed; saying « top 75 % » of it would invent a competition,
 * and painting it green would award a prize for it.
 *
 * Neither « meilleure » nor a percentage is ever called a record: the marks a
 * party really takes are crowned once, by the banners at the top of this screen.
 * These read against the parties on the bar: one player's own, or everybody's
 * when the section is switched to « Tous les joueurs ».
 */
export function measureStanding(measure: RecapMeasure): MeasureStanding | null {
  if (measure.rank === null || measure.direction === null) {
    return null;
  }

  // A first party is not a good one, whatever the figure: there is nothing
  // behind it for a colour to mean anything against.
  if (measure.past.length === 0) {
    return { text: "1ʳᵉ fois", tone: "neutral" };
  }

  const where = standing(
    measure.rank,
    measure.value,
    measure.past,
    measure.direction,
  );

  return {
    text: say(where, measure.whose === "self"),
    tone: standingTone(where),
  };
}
