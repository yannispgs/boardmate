"use client";

import { useCallback, useEffect, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorText } from "@/components/ErrorText";
import { ListState } from "@/components/ListState";
import type { DeviceSession } from "@/lib/domain";
import { deviceLabel } from "@/lib/domain/device-label";
import { getAccountRepository } from "@/lib/repositories";
import { relativeAgo } from "@/lib/ui/relative-time";
import { cardClass } from "./RolesSection";

type Pending = { kind: "one"; session: DeviceSession } | { kind: "others" };

/** The signed-in devices, with the means to sign any other one out. */
export function DevicesSection() {
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  const load = useCallback(async () => {
    try {
      setSessions(await getAccountRepository().sessions());
    } catch {
      setSessions([]);
      setError("Impossible de lire tes appareils.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function confirm() {
    const action = pending;
    setPending(null);
    setError(null);
    try {
      const repository = getAccountRepository();
      if (action?.kind === "one") {
        await repository.revokeSession(action.session.id);
      } else {
        await repository.signOutOthers();
      }
      setSignedOut(true);
    } catch {
      setError(
        action?.kind === "others"
          ? "Impossible de déconnecter les autres appareils."
          : "Impossible de déconnecter cet appareil.",
      );
    }
    await load();
  }

  const now = new Date();

  return (
    <>
      <ErrorText message={error} />
      <ListState
        loading={sessions === null}
        empty={sessions?.length === 0 && error === null}
        emptyLabel="Aucun appareil"
      >
        <ul className="flex flex-col gap-2">
          {sessions?.map(session => (
            <li key={session.id} className={cardClass}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">
                  {deviceLabel(session.userAgent)}
                </span>
                {session.current ? (
                  <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                    Cet appareil
                  </span>
                ) : null}
              </div>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                Connecté le {session.createdAt.toLocaleDateString("fr-FR")} ·
                actif {relativeAgo(session.lastActiveAt, now)}
              </span>
              {session.current ? null : (
                <button
                  type="button"
                  onClick={() => setPending({ kind: "one", session })}
                  className="self-start rounded-lg border border-black/15 px-3 py-1.5 text-sm font-medium text-rose-700 transition hover:bg-black/5 dark:border-white/15 dark:text-rose-400 dark:hover:bg-white/5"
                >
                  Déconnecter
                </button>
              )}
            </li>
          ))}
        </ul>
      </ListState>

      {sessions && sessions.length >= 2 ? (
        <button
          type="button"
          onClick={() => setPending({ kind: "others" })}
          className="self-start rounded-lg border border-black/15 px-3 py-2 text-sm font-medium text-rose-700 transition hover:bg-black/5 dark:border-white/15 dark:text-rose-400 dark:hover:bg-white/5"
        >
          Déconnecter tous les autres appareils
        </button>
      ) : null}

      {signedOut ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          L&apos;appareil peut garder l&apos;accès jusqu&apos;à une heure.
        </p>
      ) : null}

      {pending ? (
        <ConfirmDialog
          message={
            pending.kind === "one"
              ? `Déconnecter ${deviceLabel(pending.session.userAgent)} ?`
              : "Déconnecter tous les autres appareils ?"
          }
          confirmLabel="Déconnecter"
          onConfirm={confirm}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </>
  );
}
