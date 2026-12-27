"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { cardClass, roseOutlineButtonClass } from "@/components/ui";
import type { ClaudeConnection } from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { useReload } from "@/lib/hooks/use-reload";
import { getAccountRepository, getFaqRepository } from "@/lib/repositories";
import { relativeAgo } from "@/lib/ui/relative-time";
import { useListSection } from "./use-list-section";

const readConnections = () => getAccountRepository().claudeConnections();

/** The Claude connections the account consented to, each one revocable. */
export function ClaudeSection() {
  const { items, error, retry, loading, empty, confirmThen, confirmDialog } =
    useListSection(
      readConnections,
      "Impossible de lire tes connexions Claude.",
    );
  const [hasFaq, setHasFaq] = useState(false);

  // The explanation is only worth a link when someone wrote it: a FAQ question
  // that mentions Claude. Any failure just leaves the link out.
  useReload(
    useCallback(async live => {
      try {
        const entries = await getFaqRepository().list();

        if (live()) {
          setHasFaq(entries.some(entry => /claude/i.test(entry.question)));
        }
      } catch (cause) {
        // No link, or the one already there.
        reportError(cause, "claude-faq-link");
      }
    }, []),
  );

  function revoke(connection: ClaudeConnection) {
    confirmThen(
      {
        message: `Révoquer la connexion de ${connection.clientName} ?`,
        confirmLabel: "Révoquer",
      },
      () => getAccountRepository().revokeClaudeConnection(connection.family),
      "Impossible de révoquer cette connexion.",
    );
  }

  const now = new Date();

  return (
    <>
      <LoadError message={error} onRetry={retry} />
      <ListState
        loading={loading}
        empty={empty}
        emptyLabel={
          <>
            Aucune connexion Claude
            {hasFaq ? (
              <>
                {" "}
                —{" "}
                <Link href="/faq" className="underline">
                  Comment connecter Claude ?
                </Link>
              </>
            ) : null}
          </>
        }
      >
        <ul className="flex flex-col gap-2">
          {items?.map(connection => (
            <li key={connection.family} className={cardClass}>
              <span className="truncate font-medium">
                {connection.clientName}
              </span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                Autorisée le {connection.grantedAt.toLocaleDateString("fr-FR")}{" "}
                · utilisée {relativeAgo(connection.lastUsedAt, now)}
              </span>
              <button
                type="button"
                onClick={() => revoke(connection)}
                className={`${roseOutlineButtonClass} px-3 py-1.5`}
              >
                Révoquer
              </button>
            </li>
          ))}
        </ul>
      </ListState>

      {confirmDialog}
    </>
  );
}
