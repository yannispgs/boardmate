"use client";

import { useState } from "react";

import { cardClass, chipClass, roseOutlineButtonClass } from "@/components/ui";
import {
  accountEventPlace,
  BLOCK_DURATIONS,
  type BlockDuration,
  blockedUntilLabel,
  deviceLabel,
  isBlocked,
  type OwnerAccount,
  type OwnerSession,
} from "@/lib/domain";
import { relativeAgo } from "@/lib/ui/relative-time";

// The friends are in France: Paris time whatever the device's own zone.
const PARIS_DATE = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

const badgeClass = "rounded-full px-2 py-0.5 text-xs font-medium";

/**
 * One account: its address, its block if any, then each open session. The
 * owner's own card has no block button (the owner is never blocked), and no
 * « Tout déconnecter », which would sign this very screen out; the session in
 * use has no « Déconnecter » for the same reason.
 */
export function AccountConnectionsCard({
  account,
  isOwner,
  currentSessionId,
  onSignOut,
  onSignOutAll,
  onBlock,
  onUnblock,
}: Readonly<{
  account: OwnerAccount;
  isOwner: boolean;
  currentSessionId: string | null;
  onSignOut: (session: OwnerSession) => void;
  onSignOutAll: () => void;
  onBlock: (duration: BlockDuration) => void;
  onUnblock: () => void;
}>) {
  const [choosing, setChoosing] = useState(false);
  const now = new Date();
  const blocked =
    account.bannedUntil !== null && isBlocked(account.bannedUntil, now);

  return (
    <li className={cardClass} aria-label={account.email}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">
          {account.email}
        </span>
        {isOwner ? (
          <span
            className={`${badgeClass} bg-indigo-500/10 text-indigo-700 dark:text-indigo-300`}
          >
            Toi
          </span>
        ) : null}
        {blocked && account.bannedUntil ? (
          <span
            className={`${badgeClass} bg-rose-500/10 text-rose-700 dark:text-rose-300`}
          >
            Bloqué · {blockedUntilLabel(account.bannedUntil, now)}
          </span>
        ) : null}
      </div>

      {account.sessions.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {account.sessions.map(session => (
            <SessionLine
              key={session.id}
              session={session}
              current={session.id === currentSessionId}
              now={now}
              onSignOut={() => onSignOut(session)}
            />
          ))}
        </ul>
      ) : (
        <span className="text-sm text-zinc-500 dark:text-zinc-400">
          Aucune session ouverte.
        </span>
      )}

      <div className="flex flex-wrap gap-2">
        {!isOwner && account.sessions.length > 0 ? (
          <button
            type="button"
            onClick={onSignOutAll}
            className={`${roseOutlineButtonClass} px-3 py-1.5`}
          >
            Tout déconnecter
          </button>
        ) : null}
        {blocked ? (
          <button
            type="button"
            onClick={onUnblock}
            className={`${roseOutlineButtonClass} px-3 py-1.5`}
          >
            Débloquer
          </button>
        ) : null}
        {!isOwner && !blocked ? (
          <button
            type="button"
            aria-expanded={choosing}
            onClick={() => setChoosing(open => !open)}
            className={`${roseOutlineButtonClass} px-3 py-1.5`}
          >
            Bloquer…
          </button>
        ) : null}
      </div>

      {choosing && !isOwner && !blocked ? (
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="mb-1 text-xs text-zinc-500 dark:text-zinc-400">
            Bloquer pendant
          </legend>
          {BLOCK_DURATIONS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setChoosing(false);
                onBlock(value);
              }}
              className={chipClass(false)}
            >
              {label}
            </button>
          ))}
        </fieldset>
      ) : null}
    </li>
  );
}

function SessionLine({
  session,
  current,
  now,
  onSignOut,
}: Readonly<{
  session: OwnerSession;
  current: boolean;
  now: Date;
  onSignOut: () => void;
}>) {
  return (
    <li className="flex flex-col gap-1 border-t border-black/5 pt-2 dark:border-white/5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {deviceLabel(session.userAgent)}
        </span>
        {current ? (
          <span
            className={`${badgeClass} bg-indigo-500/10 text-indigo-700 dark:text-indigo-300`}
          >
            Cet appareil
          </span>
        ) : null}
      </div>
      <span className="text-xs text-zinc-500 dark:text-zinc-400">
        {session.ip ?? "IP inconnue"}
        {session.ip && !session.ipVerified ? " (non vérifiée)" : ""} ·{" "}
        {accountEventPlace(session)}
      </span>
      <span className="text-xs text-zinc-500 dark:text-zinc-400">
        Ouverte le {PARIS_DATE.format(session.createdAt)} · active{" "}
        {relativeAgo(session.lastActiveAt, now)}
      </span>
      {current ? null : (
        <button
          type="button"
          onClick={onSignOut}
          className={`${roseOutlineButtonClass} px-3 py-1.5`}
        >
          Déconnecter
        </button>
      )}
    </li>
  );
}
