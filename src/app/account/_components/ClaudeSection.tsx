"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import { cardClass, roseOutlineButtonClass } from "@/components/ui";
import type { ClaudeConnection } from "@/lib/domain";
import { getAccountRepository, getFaqRepository } from "@/lib/repositories";
import { relativeAgo } from "@/lib/ui/relative-time";

import { useListSection } from "./use-list-section";

const readConnections = () => getAccountRepository().claudeConnections();

/** The Claude connections the account consented to, each one revocable. */
export function ClaudeSection() {
  const { items, error, loading, empty, confirmThen, confirmDialog } =
    useListSection(
      readConnections,
      "Impossible de lire tes connexions Claude.",
    );
  const [hasFaq, setHasFaq] = useState(false);

  // The explanation is only worth a link when someone wrote it: a FAQ question
  // that mentions Claude. Any failure just leaves the link out.
  useEffect(() => {
    getFaqRepository()
      .list()
      .then(entries =>
        setHasFaq(entries.some(entry => /claude/i.test(entry.question))),
      )
      .catch(() => setHasFaq(false));
  }, []);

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
      <ErrorText message={error} />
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
