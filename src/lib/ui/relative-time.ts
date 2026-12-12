const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * How long ago `date` was, in French and coarse on purpose (« il y a 5 min »):
 * a device list only needs the order of magnitude. A date in the future (clock
 * skew between the phone and the server) reads as « à l'instant ».
 */
export function relativeAgo(date: Date, now: Date): string {
  const elapsed = now.getTime() - date.getTime();

  if (elapsed < MINUTE_MS) {
    return "à l'instant";
  }
  if (elapsed < HOUR_MS) {
    return `il y a ${Math.floor(elapsed / MINUTE_MS)} min`;
  }
  if (elapsed < DAY_MS) {
    return `il y a ${Math.floor(elapsed / HOUR_MS)} h`;
  }

  return `il y a ${Math.floor(elapsed / DAY_MS)} j`;
}
