/**
 * What a milestone is worth before anybody holds it. Zero is how the table
 * enters one whose points are only known once it is taken.
 */
export function pointsText(points: number): string {
  if (points === 0) {
    return "variable";
  }

  return `${points} pt${points > 1 ? "s" : ""}`;
}
