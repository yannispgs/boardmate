/**
 * Pins the page while something lies over it. The locks are counted: two
 * modals closed in any order leave the page as it was before the first, where
 * each putting back what it had found would leave it pinned for good.
 */

let holds = 0;
let found = "";

/** Pins `style`'s scroll and returns the release, which works once. */
export function lockScroll(style: { overflow: string }): () => void {
  if (holds === 0) {
    found = style.overflow;
  }

  holds += 1;
  style.overflow = "hidden";

  let released = false;

  return () => {
    if (released) {
      return;
    }

    released = true;
    holds -= 1;

    if (holds === 0) {
      style.overflow = found;
    }
  };
}
