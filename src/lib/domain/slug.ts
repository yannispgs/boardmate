/**
 * A name turned into a key: lowercase, accents dropped, anything else a single
 * dash. Two spellings of one name land on the same key. Empty when the name
 * holds no letter and no digit.
 */
export function slugFrom(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      // A single dash at each end at most: the line above has already collapsed
      // every run into one. `-+` here would backtrack for nothing.
      .replace(/^-|-$/g, "")
  );
}
