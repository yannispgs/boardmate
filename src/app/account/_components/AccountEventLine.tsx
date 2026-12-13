import { cardClass } from "@/components/ui";
import {
  type AccountEvent,
  accountEventLabel,
  accountEventPlace,
  PARIS_DATE,
} from "@/lib/domain";

/** Where and on what: only a sign-in knows its place, only it and a
 * signed-out device know their device. */
function whereOf(event: AccountEvent): string[] {
  switch (event.kind) {
    case "login":
      return [accountEventPlace(event), event.device];
    case "session_revoked":
      return [event.device];
    default:
      return [];
  }
}

/**
 * One line of an account's journal: what, when, and where from. Shared by
 * « Mon compte » and the owner's incident page (never with an IP).
 */
export function AccountEventLine({ event }: Readonly<{ event: AccountEvent }>) {
  return (
    <li className={cardClass}>
      <span className="font-medium">{accountEventLabel(event)}</span>
      <span className="text-xs text-zinc-500 dark:text-zinc-400">
        {[PARIS_DATE.format(event.at), ...whereOf(event)].join(" · ")}
      </span>
    </li>
  );
}
