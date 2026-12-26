import type { BoardgameFormState } from "@/lib/game/boardgame-form";

/** The look of every text box, number box and select of the boardgame form. */
export const fieldClass =
  "rounded-lg border border-black/15 bg-white px-3 py-2 outline-none focus:border-indigo-500 dark:border-white/15 dark:bg-zinc-900";

/**
 * What a section of the boardgame form is given: the fields it draws (`K`),
 * and how to change them — never the rest of the form.
 */
export type SectionProps<K extends keyof BoardgameFormState> = Readonly<{
  form: Pick<BoardgameFormState, K>;
  onChange: (changes: Partial<Pick<BoardgameFormState, K>>) => void;
}>;
