import { CenteredCard } from "@/components/CenteredCard";
import { type AuthorizeRequest, authorizeParams } from "@/lib/mcp/authorize";

const buttonClass =
  "flex-1 rounded-lg px-3 py-2 font-medium transition disabled:opacity-60";

/**
 * The question put to the account: which client asks, for which account, and
 * where it will be sent back. The client's name is its own choice — shown as
 * text, wrapped so that a long one stays inside the card. The form carries the
 * whole request, for the decision to check again.
 */
export function ConsentCard({
  clientName,
  email,
  host,
  request,
  failed,
  action,
}: Readonly<{
  clientName: string;
  email: string;
  host: string;
  request: AuthorizeRequest;
  failed: boolean;
  action: (formData: FormData) => void | Promise<void>;
}>) {
  return (
    <CenteredCard title="Accès à Boardmate">
      <p>
        <strong className="break-all">{clientName}</strong> demande à consulter
        Boardmate en ton nom ({email}).
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Après ton accord, tu seras renvoyé vers{" "}
        <strong className="break-all">{host}</strong>. Si ce n&apos;est pas
        l&apos;outil que tu viens d&apos;ouvrir, refuse.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-600 dark:text-zinc-300">
        <li>
          Lecture seule : les parties, les joueurs, les jeux et les stats.
        </li>
        <li>Il ne voit que ce que tu vois dans l&apos;app.</li>
        <li>Il ne peut rien créer, modifier ni supprimer.</li>
      </ul>
      {failed && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          La réponse n&apos;a pas pu être enregistrée. Réessaie.
        </p>
      )}
      <form action={action} className="flex gap-3">
        {Object.entries(authorizeParams(request)).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <button
          type="submit"
          name="decision"
          value="deny"
          className={`${buttonClass} border border-black/15 dark:border-white/15`}
        >
          Refuser
        </button>
        <button
          type="submit"
          name="decision"
          value="approve"
          className={`${buttonClass} bg-indigo-600 text-white hover:bg-indigo-500`}
        >
          Autoriser
        </button>
      </form>
    </CenteredCard>
  );
}
