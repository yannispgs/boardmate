import type { CampOutcome } from "@/lib/game/end-camps";

/**
 * Who won a game won by a camp: the camp, its members, then — right under them
 * — the tease of whoever joined it too late to play a single turn. How it ended
 * for everybody comes last, told plainly.
 */
export function CampOutcomeBanner({
  outcome,
  winnerNames,
}: Readonly<{
  outcome: CampOutcome;
  /** The winning players, empty when the camp won with nobody in it. */
  winnerNames: string;
}>) {
  return (
    <div className="flex max-w-sm flex-col items-center gap-3 pb-3">
      <div className="text-zinc-500 dark:text-zinc-400">
        <p className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          {outcome.title}
        </p>
        {winnerNames === "" ? (
          <p>Personne dans ce camp : toute la table perd.</p>
        ) : (
          <p>
            Bravo <span className="font-semibold">{winnerNames}</span> 🎉
          </p>
        )}
      </div>

      {outcome.teases.length > 0 ? (
        <div
          data-testid="camp-teases"
          className="flex w-full flex-col gap-2 rounded-xl border-2 border-amber-500 bg-amber-500/10 px-4 py-3 text-base font-medium text-amber-900 dark:text-amber-200"
        >
          {outcome.teases.map(tease => (
            <p key={tease}>{tease}</p>
          ))}
        </div>
      ) : null}

      <dl className="flex flex-col gap-0.5 text-sm text-zinc-500 dark:text-zinc-400">
        {outcome.fates.map(fate => (
          <div key={fate.key}>
            <dt className="inline">{fate.label} : </dt>
            <dd className="inline">{fate.names.join(", ")}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
