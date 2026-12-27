/**
 * Keeps a background read from landing on top of a write: the read that heals
 * a screen when the network returns must neither show what was there before a
 * change still on its way, nor undo one the screen already shows.
 */
export interface WriteGate {
  /** Runs a write at once. Writes may overlap, or sit inside one another. */
  write<T>(run: () => Promise<T>): Promise<T>;
  /**
   * Waits until no write is in flight, then reads — and reads again when one
   * started meanwhile, since the answer may predate it.
   *
   * Never call it from inside a write: it would wait for itself.
   */
  read<T>(fetch: () => Promise<T>): Promise<T>;
}

/** One gate per set of data: what it does not see, it cannot hold back. */
export function createWriteGate(): WriteGate {
  let inFlight = 0;
  let started = 0;
  let waiting: Array<() => void> = [];

  async function idle() {
    while (inFlight > 0) {
      await new Promise<void>(resolve => {
        waiting.push(resolve);
      });
    }
  }

  return {
    async write(run) {
      inFlight += 1;
      started += 1;

      try {
        return await run();
      } finally {
        inFlight -= 1;

        if (inFlight === 0) {
          const released = waiting;

          waiting = [];

          for (const release of released) {
            release();
          }
        }
      }
    },

    async read(fetch) {
      for (;;) {
        await idle();

        const asOf = started;
        const answer = await fetch();

        if (asOf === started) {
          return answer;
        }
      }
    },
  };
}
