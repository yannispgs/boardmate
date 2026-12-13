"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AuditEntryCardList } from "@/app/admin/history/_components/AuditEntryCardList";
import type { ConfirmRequest } from "@/components/ConfirmDialog";
import { ErrorText } from "@/components/ErrorText";
import {
  cardClass,
  roseOutlineButtonClass,
  sectionHeadingClass,
} from "@/components/ui";
import { useConfirm } from "@/components/use-confirm";
import {
  type AccountEvent,
  AccountItemNotFoundError,
  accountEventLabel,
  accountEventPlace,
  type BlockDuration,
  blockedUntilLabel,
  blockFailureMessage,
  deviceLabel,
  type IncidentDetail,
  incidentActionsLabel,
  incidentKindLabel,
  ipBlockFailureMessage,
  isBlocked,
  PARIS_DATE,
} from "@/lib/domain";
import { getOwnerRepository } from "@/lib/repositories";

import { BlockChooser } from "./BlockChooser";
import { IncidentStateBadge } from "./IncidentStateBadge";

const FOR_HOW_LONG: Record<BlockDuration, string> = {
  "1h": "pendant 1 h",
  "24h": "pendant 24 h",
  "7d": "pendant 7 jours",
  forever: "jusqu'au déblocage",
};

const badgeClass = "rounded-full px-2 py-0.5 text-xs font-medium";
const blockedBadgeClass = `${badgeClass} bg-rose-500/10 text-rose-700 dark:text-rose-300`;
const mutedClass = "text-sm text-zinc-500 dark:text-zinc-400";

/**
 * Loads the incident, then runs the owner's actions on it: each one — after a
 * confirmation, or straight away — then reads the incident again.
 */
function useIncident(id: number) {
  const [detail, setDetail] = useState<IncidentDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { requestConfirm, confirmDialog } = useConfirm();

  const load = useCallback(async () => {
    try {
      setDetail(await getOwnerRepository().incident(id));
    } catch (caught) {
      if (caught instanceof AccountItemNotFoundError) {
        setMissing(true);
      } else {
        setError("Impossible de lire cet incident.");
      }
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(
    action: () => Promise<void>,
    failure: string | ((error: unknown) => string),
  ) {
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(typeof failure === "string" ? failure : failure(caught));
    }
    await load();
  }

  function confirmThen(
    request: Omit<ConfirmRequest, "onConfirm">,
    action: () => Promise<void>,
    failure: string | ((error: unknown) => string),
  ) {
    requestConfirm({ ...request, onConfirm: () => run(action, failure) });
  }

  return { detail, missing, error, run, confirmThen, confirmDialog };
}

/**
 * One incident: what happened and what was done, the owner's actions, then
 * what the account did from 24 h before to 24 h after — its journal and its
 * changes — to judge whether it is about this account alone.
 *
 * The account's buttons are not drawn for the owner's own account (never
 * blocked) nor for an incident that names no account; the IP's are drawn
 * whenever the incident has one.
 */
export function IncidentDetailScreen({
  id,
  ownerId,
}: Readonly<{ id: number; ownerId: string }>) {
  const { detail, missing, error, run, confirmThen, confirmDialog } =
    useIncident(id);
  const repo = getOwnerRepository;

  if (missing) {
    return <p className={mutedClass}>Cet incident n'existe pas ou plus.</p>;
  }
  if (!detail) {
    return error ? (
      <ErrorText message={error} />
    ) : (
      <p className={mutedClass}>Chargement…</p>
    );
  }

  const { incident, account } = detail;
  const now = new Date();
  const userId = incident.userId;
  const accountBlocked =
    account !== null && isBlocked(account.bannedUntil, now);
  const accountActions =
    userId !== null && account !== null && userId !== ownerId;
  const email = account?.email ?? incident.email ?? "ce compte";
  const ip = incident.ip;

  function blockAccount(duration: BlockDuration) {
    if (userId === null) {
      return;
    }
    confirmThen(
      {
        message: `Bloquer ${email} ${FOR_HOW_LONG[duration]} ?`,
        confirmLabel: "Bloquer",
        warning:
          "Toutes ses sessions seront fermées et il ne pourra plus se connecter.",
      },
      () => repo().blockAccount(userId, duration),
      blockFailureMessage,
    );
  }

  function unblockAccount() {
    if (userId === null) {
      return;
    }
    confirmThen(
      { message: `Débloquer ${email} ?`, confirmLabel: "Débloquer" },
      () => repo().unblockAccount(userId),
      "Impossible de débloquer ce compte.",
    );
  }

  function blockIp(duration: BlockDuration) {
    if (ip === null) {
      return;
    }
    confirmThen(
      {
        message: `Bloquer l'IP ${ip} ${FOR_HOW_LONG[duration]} ?`,
        confirmLabel: "Bloquer",
        warning:
          "Plus aucune connexion ni page depuis cette IP. Elle peut être partagée (opérateur mobile, VPN).",
      },
      () => repo().blockIp(ip, duration, incident.id),
      ipBlockFailureMessage,
    );
  }

  function unblockIp() {
    if (ip === null) {
      return;
    }
    confirmThen(
      { message: `Débloquer l'IP ${ip} ?`, confirmLabel: "Débloquer" },
      () => repo().unblockIp(ip),
      "Impossible de débloquer cette IP.",
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <ErrorText message={error} />

      <section className={cardClass} aria-label="Incident">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 font-medium">
            {incidentKindLabel(incident.kind)}
          </span>
          <IncidentStateBadge incident={incident} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-zinc-500">Date</dt>
          <dd>{PARIS_DATE.format(incident.occurredAt)}</dd>
          <dt className="text-zinc-500">Compte</dt>
          <dd className="flex flex-wrap items-center gap-2 break-all">
            {account?.email ?? incident.email ?? "Inconnu"}
            {userId === null ? (
              <span className="text-zinc-500">(aucun compte)</span>
            ) : null}
            {accountBlocked && account?.bannedUntil ? (
              <span className={blockedBadgeClass}>
                Bloqué · {blockedUntilLabel(account.bannedUntil, now)}
              </span>
            ) : null}
          </dd>
          <dt className="text-zinc-500">IP</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {ip ?? "Inconnue"}
            {detail.ipBlocked ? (
              <span className={blockedBadgeClass}>Bloquée</span>
            ) : null}
          </dd>
          <dt className="text-zinc-500">Lieu</dt>
          <dd>{accountEventPlace(incident)}</dd>
          <dt className="text-zinc-500">Appareil</dt>
          <dd className="break-all">
            {deviceLabel(incident.userAgent)}
            {incident.userAgent ? (
              <span className="block text-xs text-zinc-500">
                {incident.userAgent}
              </span>
            ) : null}
          </dd>
          <dt className="text-zinc-500">Actions prises</dt>
          <dd>{incidentActionsLabel(incident)}</dd>
        </dl>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className={sectionHeadingClass}>Que faire</h2>
        <div className="flex flex-wrap items-start gap-2">
          {incident.handledAt === null ? (
            <button
              type="button"
              onClick={() =>
                run(
                  () => repo().markIncidentHandled(incident.id),
                  "Impossible de marquer cet incident traité.",
                )
              }
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500"
            >
              Marquer traité
            </button>
          ) : null}
          {accountActions && accountBlocked ? (
            <button
              type="button"
              onClick={unblockAccount}
              className={`${roseOutlineButtonClass} px-3 py-1.5`}
            >
              Débloquer le compte
            </button>
          ) : null}
          {accountActions && !accountBlocked ? (
            <BlockChooser label="Bloquer le compte…" onChoose={blockAccount} />
          ) : null}
          {ip !== null && detail.ipBlocked ? (
            <button
              type="button"
              onClick={unblockIp}
              className={`${roseOutlineButtonClass} px-3 py-1.5`}
            >
              Débloquer l'IP
            </button>
          ) : null}
          {ip !== null && !detail.ipBlocked ? (
            <BlockChooser label="Bloquer l'IP…" onChoose={blockIp} />
          ) : null}
        </div>
        {userId !== null && account !== null ? (
          <Link
            href={`/admin/connexions#${userId}`}
            className="self-start text-sm font-medium text-indigo-600 transition hover:text-indigo-500 dark:text-indigo-400"
          >
            Voir ses sessions
          </Link>
        ) : null}
      </section>

      {userId === null ? null : (
        <>
          <section className="flex flex-col gap-3">
            <h2 className={sectionHeadingClass}>Journal du compte</h2>
            <p className={mutedClass}>De 24 h avant à 24 h après l'incident.</p>
            {detail.events.length === 0 ? (
              <p className={mutedClass}>
                Rien dans le journal sur cette période.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {detail.events.map(event => (
                  <JournalLine key={event.id} event={event} />
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h2 className={sectionHeadingClass}>Modifications</h2>
            {detail.audit.length === 0 ? (
              <p className={mutedClass}>
                Aucune modification sur cette période.
              </p>
            ) : (
              <AuditEntryCardList entries={detail.audit} />
            )}
          </section>
        </>
      )}

      {confirmDialog}
    </div>
  );
}

/** A journal line as « Mon compte » shows it, with place and device always. */
function JournalLine({ event }: Readonly<{ event: AccountEvent }>) {
  return (
    <li className={cardClass}>
      <span className="font-medium">{accountEventLabel(event)}</span>
      <span className="text-xs text-zinc-500 dark:text-zinc-400">
        {[
          PARIS_DATE.format(event.at),
          ...(event.kind === "login" ? [accountEventPlace(event)] : []),
          event.device,
        ].join(" · ")}
      </span>
    </li>
  );
}
