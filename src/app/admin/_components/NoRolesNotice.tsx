/**
 * The guard behind the hidden tabs rather than a notice on the way in: the home
 * screen already withholds the tile, so the only way to read this sentence is
 * to have typed the address — or to be looking through a simulated role that
 * took the right away.
 */
export function NoRolesNotice({ shown }: Readonly<{ shown: boolean }>) {
  if (!shown) {
    return null;
  }

  return (
    <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-800 dark:text-amber-200">
      Ton compte n&apos;a pas la permission « Consulter les rôles » : les
      onglets « Rôles » et « Comptes » ne te sont pas proposés. Demande à un
      administrateur de te l&apos;attribuer.
    </p>
  );
}
