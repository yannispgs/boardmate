"use client";

import { FaqQuestion } from "@/components/FaqQuestion";
import { sectionHeadingClass } from "@/components/ui";
import type { FaqEntry } from "@/lib/domain";
import { ofKind } from "@/lib/game/faq";

/**
 * One titled block of the FAQ read during a game — the questions of the game
 * itself, or of one extension on the table. Its setup steps, if it has any,
 * come first under their own heading: they are read before anything is asked. Read-only: mid-game is no moment to
 * be rewriting the rules, that is what the FAQ screen is for.
 */
export function FaqSection({
  title,
  entries,
}: Readonly<{
  title: string;
  entries: FaqEntry[];
}>) {
  const setup = ofKind(entries, "setup");
  const questions = ofKind(entries, "question");

  return (
    <section className="flex flex-col gap-2">
      <h3 className={sectionHeadingClass}>{title}</h3>

      {setup.length > 0 ? (
        <>
          <h4 className="text-xs font-medium text-zinc-500">Mise en place</h4>
          <ul className="flex flex-col gap-2">
            {setup.map(entry => (
              <FaqQuestion key={entry.id} entry={entry} />
            ))}
          </ul>
        </>
      ) : null}

      {setup.length > 0 && questions.length > 0 ? (
        <h4 className="text-xs font-medium text-zinc-500">Questions</h4>
      ) : null}

      <ul className="flex flex-col gap-2">
        {questions.map(entry => (
          <FaqQuestion key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  );
}
