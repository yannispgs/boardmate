"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import type { ClaudeConnection } from "@/lib/domain";
import { getAccountRepository, getFaqRepository } from "@/lib/repositories";
import { relativeAgo } from "@/lib/ui/relative-time";
import { cardClass } from "./RolesSection";

/** The Claude connections the account consented to, each one revocable. */
export function ClaudeSection() {
  const [connections, setConnections] = useState<ClaudeConnection[] | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ClaudeConnection | null>(null);
  const [hasFaq, setHasFaq] = useState(false);

  const load = useCallback(async () => {
    try {
      setConnections(await getAccountRepository().claudeConnections());
    } catch {
      setConnections([]);
      setError("Impossible de lire tes connexions Claude.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  async function confirm() {
    const connection = pending;
    setPending(null);
    setError(null);
    try {
      if (connection) {
        await getAccountRepository().revokeClaudeConnection(connection.family);
      }
    } catch {
      setError("Impossible de révoquer cette connexion.");
    }
    await load();
  }

  const now = new Date();

  return (
    <>
      <ErrorText message={error} />
      <ListState
        loading={connections === null}
        empty={connections?.length === 0 && error === null}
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
          {connections?.map(connection => (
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
                onClick={() => setPending(connection)}
                className="self-start rounded-lg border border-black/15 px-3 py-1.5 text-sm font-medium text-rose-700 transition hover:bg-black/5 dark:border-white/15 dark:text-rose-400 dark:hover:bg-white/5"
              >
                Révoquer
              </button>
            </li>
          ))}
        </ul>
      </ListState>

      {pending ? (
        <ConfirmDialog
          message={`Révoquer la connexion de ${pending.clientName} ?`}
          confirmLabel="Révoquer"
          onConfirm={confirm}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </>
  );
}
