"use client";

import { useState } from "react";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import { cardClass, roseOutlineButtonClass } from "@/components/ui";
import type { DeviceSession } from "@/lib/domain";
import { deviceLabel } from "@/lib/domain/device-label";
import { getAccountRepository } from "@/lib/repositories";
import { relativeAgo } from "@/lib/ui/relative-time";

import { useListSection } from "./use-list-section";

const readSessions = () => getAccountRepository().sessions();

/** The signed-in devices, with the means to sign any other one out. */
export function DevicesSection() {
  const { items, error, retry, loading, empty, confirmThen, confirmDialog } =
    useListSection(readSessions, "Impossible de lire tes appareils.");
  const [signedOut, setSignedOut] = useState(false);

  function signOut(session: DeviceSession) {
    confirmThen(
      {
        message: `Déconnecter ${deviceLabel(session.userAgent)} ?`,
        confirmLabel: "Déconnecter",
      },
      async () => {
        await getAccountRepository().revokeSession(session.id);
        setSignedOut(true);
      },
      "Impossible de déconnecter cet appareil.",
    );
  }

  function signOutOthers() {
    confirmThen(
      {
        message: "Déconnecter tous les autres appareils ?",
        confirmLabel: "Déconnecter",
      },
      async () => {
        await getAccountRepository().signOutOthers();
        setSignedOut(true);
      },
      "Impossible de déconnecter les autres appareils.",
    );
  }

  const now = new Date();

  return (
    <>
      <LoadError message={error} onRetry={retry} />
      <ListState loading={loading} empty={empty} emptyLabel="Aucun appareil">
        <ul className="flex flex-col gap-2">
          {items?.map(session => (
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
                  onClick={() => signOut(session)}
                  className={`${roseOutlineButtonClass} px-3 py-1.5`}
                >
                  Déconnecter
                </button>
              )}
            </li>
          ))}
        </ul>
      </ListState>

      {items && items.length >= 2 ? (
        <button
          type="button"
          onClick={() => signOutOthers()}
          className={`${roseOutlineButtonClass} px-3 py-2`}
        >
          Déconnecter tous les autres appareils
        </button>
      ) : null}

      {signedOut ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          L&apos;appareil peut garder l&apos;accès jusqu&apos;à une heure.
        </p>
      ) : null}

      {confirmDialog}
    </>
  );
}
