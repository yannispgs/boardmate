"use client";

import Link from "next/link";
import { useCallback, useState } from "react";

import { AccountEventLine } from "@/app/account/_components/AccountEventLine";
import { AuditEntryCardList } from "@/app/admin/history/_components/AuditEntryCardList";
import type { ConfirmRequest } from "@/components/ConfirmDialog";
import { LoadError } from "@/components/LoadError";
import {
  type ActionFailure,
  runThenReload,
} from "@/components/run-then-reload";
import {
  cardClass,
  roseOutlineButtonClass,
  sectionHeadingClass,
} from "@/components/ui";
import { useConfirm } from "@/components/use-confirm";
import {
  AccountItemNotFoundError,
  accountEventPlace,
  type BlockDuration,
  blockedUntilLabel,
  blockFailureMessage,
  deviceLabel,
  type IncidentDetail,
  incidentActionsLabel,
  incidentIpLabel,
  incidentKindLabel,
  ipBlockedLabel,
  ipBlockFailureMessage,
  isBlocked,
  localDateTime,
} from "@/lib/domain";
import { reportError } from "@/lib/errors/report-error";
import { useReload } from "@/lib/hooks/use-reload";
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

const READ_FAILED = "Impossible de lire cet incident.";

/**
 * Loads the incident, then runs the owner's actions on it: each one — after a
 * confirmation, or straight away — then reads the incident again.
 */
function useIncident(id: number) {
  const [detail, setDetail] = useState<IncidentDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { requestConfirm, confirmDialog } = useConfirm();

  const load = useReload(
    useCallback(
      async live => {
        try {
          const read = await getOwnerRepository().incident(id);

          if (live()) {
            setDetail(read);
            // What an action said stays: only the reading is settled here.
            setError(current => (current === READ_FAILED ? null : current));
          }
        } catch (error_) {
          if (!live()) {
            return;
          }

          if (error_ instanceof AccountItemNotFoundError) {
            setMissing(true);
          } else {
            reportError(error_, "incident-read");
            setError(READ_FAILED);
          }
        }
      },
      [id],
    ),
  );

  function run(action: () => Promise<void>, failure: ActionFailure) {
    return runThenReload(action, failure, { load, setError });
  }

  function confirmThen(
    request: Omit<ConfirmRequest, "onConfirm">,
    action: () => Promise<void>,
    failure: ActionFailure,
  ) {
    requestConfirm({ ...request, onConfirm: () => run(action, failure) });
  }

  const retry = error === READ_FAILED ? load : undefined;

  return { detail, missing, error, retry, run, confirmThen, confirmDialog };
}

type IncidentRun = ReturnType<typeof useIncident>["run"];
type IncidentConfirmThen = ReturnType<typeof useIncident>["confirmThen"];

/**
 * One incident: what happened and what was done, the owner's actions, then
 * what the account did from 24 h before to 24 h after — its journal and its
 * changes — to judge whether it is about this account alone.
 */
export function IncidentDetailScreen({
  id,
  ownerId,
}: Readonly<{ id: number; ownerId: string }>) {
  const { detail, missing, error, retry, run, confirmThen, confirmDialog } =
    useIncident(id);

  if (missing) {
    return <p className={mutedClass}>Cet incident n'existe pas ou plus.</p>;
  }
  if (!detail) {
    return error ? (
      <LoadError message={error} onRetry={retry} />
    ) : (
      <p className={mutedClass}>Chargement…</p>
    );
  }

  const now = new Date();

  return (
    <div className="flex flex-col gap-8">
      <LoadError message={error} onRetry={retry} />
      <IncidentFacts detail={detail} now={now} />
      <IncidentActions
        detail={detail}
        ownerId={ownerId}
        now={now}
        run={run}
        confirmThen={confirmThen}
      />
      {detail.incident.userId === null ? null : (
        <AccountAround detail={detail} />
      )}
      {confirmDialog}
    </div>
  );
}

/** What happened: the incident's own facts, and what is blocked now. */
function IncidentFacts({
  detail,
  now,
}: Readonly<{ detail: IncidentDetail; now: Date }>) {
  const { incident, account } = detail;
  const accountBlocked =
    account !== null && isBlocked(account.bannedUntil, now);

  return (
    <section className={cardClass} aria-label="Incident">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 font-medium">
          {incidentKindLabel(incident.kind)}
        </span>
        <IncidentStateBadge incident={incident} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-zinc-500">Date</dt>
        <dd>{localDateTime(incident.occurredAt)}</dd>
        <dt className="text-zinc-500">Compte</dt>
        <dd className="flex flex-wrap items-center gap-2 break-all">
          {account?.email ?? incident.email ?? "Inconnu"}
          {incident.userId === null ? (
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
          {incidentIpLabel(incident, "Inconnue")}
          {detail.ipBlocked ? (
            <span className={blockedBadgeClass}>
              {ipBlockedLabel(detail.ipBlockedUntil)}
            </span>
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
  );
}

/**
 * The owner's actions. The account's buttons are not drawn for the owner's
 * own account (never blocked) nor for an incident that names no account; the
 * IP's are drawn whenever the incident has one.
 */
function IncidentActions({
  detail,
  ownerId,
  now,
  run,
  confirmThen,
}: Readonly<{
  detail: IncidentDetail;
  ownerId: string;
  now: Date;
  run: IncidentRun;
  confirmThen: IncidentConfirmThen;
}>) {
  const { incident, account } = detail;
  const userId = incident.userId;

  return (
    <section className="flex flex-col gap-3">
      <h2 className={sectionHeadingClass}>Que faire</h2>
      <div className="flex flex-wrap items-start gap-2">
        {incident.handledAt === null ? (
          <button
            type="button"
            onClick={() =>
              run(
                () => getOwnerRepository().markIncidentHandled(incident.id),
                "Impossible de marquer cet incident traité.",
              )
            }
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500"
          >
            Marquer traité
          </button>
        ) : null}
        {userId !== null && account !== null && userId !== ownerId ? (
          <AccountButtons
            userId={userId}
            email={account.email}
            blocked={isBlocked(account.bannedUntil, now)}
            confirmThen={confirmThen}
          />
        ) : null}
        {incident.ip === null ? null : (
          <IpButtons
            ip={incident.ip}
            incidentId={incident.id}
            blocked={detail.ipBlocked}
            confirmThen={confirmThen}
          />
        )}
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
  );
}

/** Block the account (after choosing for how long), or unblock it. */
function AccountButtons({
  userId,
  email,
  blocked,
  confirmThen,
}: Readonly<{
  userId: string;
  email: string;
  blocked: boolean;
  confirmThen: IncidentConfirmThen;
}>) {
  if (blocked) {
    return (
      <button
        type="button"
        onClick={() =>
          confirmThen(
            { message: `Débloquer ${email} ?`, confirmLabel: "Débloquer" },
            () => getOwnerRepository().unblockAccount(userId),
            "Impossible de débloquer ce compte.",
          )
        }
        className={`${roseOutlineButtonClass} px-3 py-1.5`}
      >
        Débloquer le compte
      </button>
    );
  }

  return (
    <BlockChooser
      label="Bloquer le compte…"
      onChoose={(duration: BlockDuration) =>
        confirmThen(
          {
            message: `Bloquer ${email} ${FOR_HOW_LONG[duration]} ?`,
            confirmLabel: "Bloquer",
            warning:
              "Toutes ses sessions seront fermées et il ne pourra plus se connecter.",
          },
          () => getOwnerRepository().blockAccount(userId, duration),
          blockFailureMessage,
        )
      }
    />
  );
}

/** Block the incident's IP (after choosing for how long), or unblock it. */
function IpButtons({
  ip,
  incidentId,
  blocked,
  confirmThen,
}: Readonly<{
  ip: string;
  incidentId: number;
  blocked: boolean;
  confirmThen: IncidentConfirmThen;
}>) {
  if (blocked) {
    return (
      <button
        type="button"
        onClick={() =>
          confirmThen(
            { message: `Débloquer l'IP ${ip} ?`, confirmLabel: "Débloquer" },
            () => getOwnerRepository().unblockIp(ip),
            "Impossible de débloquer cette IP.",
          )
        }
        className={`${roseOutlineButtonClass} px-3 py-1.5`}
      >
        Débloquer l'IP
      </button>
    );
  }

  return (
    <BlockChooser
      label="Bloquer l'IP…"
      onChoose={(duration: BlockDuration) =>
        confirmThen(
          {
            message: `Bloquer l'IP ${ip} ${FOR_HOW_LONG[duration]} ?`,
            confirmLabel: "Bloquer",
            warning:
              "Plus aucune connexion ni page depuis cette IP. Elle peut être partagée (opérateur mobile, VPN).",
          },
          () => getOwnerRepository().blockIp(ip, duration, incidentId),
          ipBlockFailureMessage,
        )
      }
    />
  );
}

/** What the account did from 24 h before to 24 h after: journal and changes. */
function AccountAround({ detail }: Readonly<{ detail: IncidentDetail }>) {
  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className={sectionHeadingClass}>Journal du compte</h2>
        <p className={mutedClass}>De 24 h avant à 24 h après l'incident.</p>
        {detail.events.length === 0 ? (
          <p className={mutedClass}>Rien dans le journal sur cette période.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {detail.events.map(event => (
              <AccountEventLine key={event.id} event={event} />
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className={sectionHeadingClass}>Modifications</h2>
        {detail.audit.length === 0 ? (
          <p className={mutedClass}>Aucune modification sur cette période.</p>
        ) : (
          <AuditEntryCardList entries={detail.audit} />
        )}
      </section>
    </>
  );
}
