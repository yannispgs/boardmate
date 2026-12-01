import { Fragment } from "react";

import { extremeWording, type SharedExtreme } from "@/lib/game/shared-extreme";

/**
 * Who took a party's extreme, and where: « Lulu et Édouard ont perdu 5 points
 * à la donne 4 » when they took it on the same manche, « Marine (donne 3) et
 * Lulu (donne 4) ont perdu 5 points » otherwise.
 */
export function ExtremeSentence({
  extreme,
  unit,
  verb,
  amount,
  tail,
}: Readonly<{
  extreme: SharedExtreme;
  /** What a manche is called, lower case (« donne »). */
  unit: string;
  /** The verb for one taker, then for several (« a perdu », « ont perdu »). */
  verb: readonly [string, string];
  /** What they took, said after the verb (« 5 points d'un coup »). */
  amount: string;
  /** What it was, said after the dash (« la plus grosse chute de la partie »). */
  tail: string;
}>) {
  const { names, said, where } = extremeWording(extreme, unit, verb);

  return (
    <>
      {names.map(taker => (
        <Fragment key={taker.playerId}>
          {taker.lead}
          <span className="font-semibold">{taker.name}</span>
          {taker.note}
        </Fragment>
      ))}{" "}
      {said} {amount}
      {where} — {tail}.
    </>
  );
}
