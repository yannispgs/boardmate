"use client";

import { useEffect, useRef } from "react";

import { useListSection } from "@/app/account/_components/use-list-section";
import { ListState } from "@/components/ListState";
import { LoadError } from "@/components/LoadError";
import {
  type BlockDuration,
  blockFailureMessage,
  deviceLabel,
  type OwnerAccount,
  type OwnerSession,
} from "@/lib/domain";
import { getOwnerRepository } from "@/lib/repositories";

import { AccountConnectionsCard } from "./AccountConnectionsCard";

const readAccounts = () => getOwnerRepository().accounts();

const FOR_HOW_LONG: Record<BlockDuration, string> = {
  "1h": "pendant 1 h",
  "24h": "pendant 24 h",
  "7d": "pendant 7 jours",
  forever: "jusqu'au déblocage",
};

/** Every account with its open sessions, and the owner's actions on them. */
export function ConnectionsScreen({
  ownerId,
  currentSessionId,
}: Readonly<{ ownerId: string; currentSessionId: string | null }>) {
  const { items, error, retry, loading, empty, confirmThen, confirmDialog } =
    useListSection(readAccounts, "Impossible de lire les connexions.");

  // `#<user id>` (from an incident) names a card that exists only once the
  // list is read: the browser's own jump to the anchor came too early. Once,
  // on the first read: a reload after an action must not jump back.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!items || scrolled.current) {
      return;
    }
    scrolled.current = true;
    const anchor = decodeURIComponent(globalThis.location.hash.slice(1));
    if (anchor) {
      document.getElementById(anchor)?.scrollIntoView({ block: "start" });
    }
  }, [items]);

  function signOut(account: OwnerAccount, session: OwnerSession) {
    confirmThen(
      {
        message: `Déconnecter ${deviceLabel(session.userAgent)} de ${account.email} ?`,
        confirmLabel: "Déconnecter",
        warning: "L'appareil peut garder l'accès jusqu'à une heure.",
      },
      () => getOwnerRepository().revokeSession(session.id),
      "Impossible de déconnecter cette session.",
    );
  }

  function signOutAll(account: OwnerAccount) {
    confirmThen(
      {
        message: `Déconnecter toutes les sessions de ${account.email} ?`,
        confirmLabel: "Tout déconnecter",
        warning: "Les appareils peuvent garder l'accès jusqu'à une heure.",
      },
      async () => {
        await getOwnerRepository().revokeAllSessions(account.userId);
      },
      "Impossible de déconnecter ce compte.",
    );
  }

  function block(account: OwnerAccount, duration: BlockDuration) {
    confirmThen(
      {
        message: `Bloquer ${account.email} ${FOR_HOW_LONG[duration]} ?`,
        confirmLabel: "Bloquer",
        warning:
          "Toutes ses sessions seront fermées et il ne pourra plus se connecter.",
      },
      () => getOwnerRepository().blockAccount(account.userId, duration),
      blockFailureMessage,
    );
  }

  function unblock(account: OwnerAccount) {
    confirmThen(
      {
        message: `Débloquer ${account.email} ?`,
        confirmLabel: "Débloquer",
      },
      () => getOwnerRepository().unblockAccount(account.userId),
      "Impossible de débloquer ce compte.",
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <LoadError message={error} onRetry={retry} />
      <ListState
        loading={loading}
        empty={empty}
        emptyLabel="Aucune session ouverte."
      >
        <ul className="flex flex-col gap-3">
          {items?.map(account => (
            <AccountConnectionsCard
              key={account.userId}
              account={account}
              isOwner={account.userId === ownerId}
              currentSessionId={currentSessionId}
              onSignOut={session => signOut(account, session)}
              onSignOutAll={() => signOutAll(account)}
              onBlock={duration => block(account, duration)}
              onUnblock={() => unblock(account)}
            />
          ))}
        </ul>
      </ListState>

      {confirmDialog}
    </div>
  );
}
