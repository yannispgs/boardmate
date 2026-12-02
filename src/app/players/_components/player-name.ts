/** The name field, creating or renaming: red once the name is refused. */
export function nameInputClass(invalid: boolean): string {
  return `rounded-lg border bg-white px-3 py-2 outline-none dark:bg-zinc-900 ${
    invalid
      ? "border-red-500 focus:border-red-500"
      : "border-black/15 focus:border-indigo-500 dark:border-white/15"
  }`;
}
