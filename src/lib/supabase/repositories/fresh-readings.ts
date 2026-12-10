/**
 * Keeps the readings of one row in order, on a network that answers late and
 * out of turn: a reading is shown only if it is newer than the one on screen
 * and no write of this phone's landed while it was on its way (it may predate
 * that write, and would undo it on screen).
 *
 * `ask()` is called as a reading sets out; the function it returns, as its
 * answer comes back, says whether to show it.
 */
export function createFreshReadings() {
  let asked = 0;
  let shown = 0;
  let writes = 0;

  return {
    ask(): () => boolean {
      asked += 1;
      const ticket = asked;
      const since = writes;

      return () => {
        if (ticket < shown || since !== writes) {
          return false;
        }

        shown = ticket;

        return true;
      };
    },

    /** A write of this phone's has landed. */
    wrote() {
      writes += 1;
    },
  };
}
