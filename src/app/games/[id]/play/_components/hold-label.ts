/**
 * What a tap on the clock does, said to the screen reader and to the tests:
 * pause it, start it again — or, while the game is still being set up, launch
 * the game.
 */
export function holdLabel(running: boolean, toLaunch: boolean): string {
  if (toLaunch) {
    return "Lancer la partie";
  }

  return running ? "Mettre en pause" : "Reprendre";
}
