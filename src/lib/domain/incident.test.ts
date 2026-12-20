import { afterEach, describe, expect, it, vi } from "vitest";

import {
  incidentActionsLabel,
  incidentIpLabel,
  incidentKindLabel,
  incidentStateLabel,
  ipBlockedLabel,
  ipBlockFailureMessage,
  OwnIpBlockError,
  ServerIpBlockError,
} from "./incident";

// Dates are read on the reader's clock: some tests set the device's zone.
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("incidentKindLabel", () => {
  it.each([
    ["out_of_app_login", "Connexion hors de l'appli"],
    ["blocked_ip_login", "Tentative depuis une IP bloquée"],
    ["foreign_login", "Connexion depuis l'étranger"],
    ["internal_refusal", "Refus interne"],
  ])("%s reads « %s »", (kind, label) => {
    expect(incidentKindLabel(kind)).toBe(label);
  });

  it("shows an unknown kind as it is rather than hide it", () => {
    expect(incidentKindLabel("new_kind")).toBe("new_kind");
    expect(incidentKindLabel(null)).toBe("Incident");
  });
});

describe("incidentActionsLabel", () => {
  it("names each automatic action", () => {
    expect(
      incidentActionsLabel({
        actionsTaken: [
          "account_blocked",
          "sessions_closed",
          "mcp_revoked",
          "ip_blocked",
        ],
        processedAt: new Date(),
      }),
    ).toBe(
      "Compte bloqué, sessions fermées, connexions Claude coupées, IP bloquée",
    );
  });

  it("says when nothing was done", () => {
    expect(
      incidentActionsLabel({ actionsTaken: [], processedAt: new Date() }),
    ).toBe("Aucune action automatique");
  });

  it("shows an action this app does not know yet as it is", () => {
    expect(
      incidentActionsLabel({
        actionsTaken: ["new_action"],
        processedAt: new Date(),
      }),
    ).toBe("New_action");
  });

  it("says when the reaction has not run yet", () => {
    expect(incidentActionsLabel({ actionsTaken: [], processedAt: null })).toBe(
      "Réaction en attente",
    );
  });
});

describe("incidentStateLabel", () => {
  it("is « À traiter » until handled, « Traité » after", () => {
    expect(incidentStateLabel({ handledAt: null })).toBe("À traiter");
    expect(incidentStateLabel({ handledAt: new Date() })).toBe("Traité");
  });
});

describe("ipBlockFailureMessage", () => {
  it("says a server's IP cannot be blocked", () => {
    expect(ipBlockFailureMessage(new ServerIpBlockError())).toBe(
      "C'est l'IP du serveur de Boardmate : elle ne peut pas être bloquée.",
    );
  });

  it("says the owner's own IP cannot be blocked", () => {
    expect(ipBlockFailureMessage(new OwnIpBlockError())).toBe(
      "Tu ne peux pas bloquer ta propre adresse IP.",
    );
  });

  it("says it plainly otherwise", () => {
    expect(ipBlockFailureMessage(new Error("x"))).toBe(
      "Impossible de bloquer cette IP.",
    );
  });
});

describe("ipBlockedLabel", () => {
  it("says « jusqu'au déblocage » for a block with no end", () => {
    expect(ipBlockedLabel(null)).toBe("Bloquée jusqu'au déblocage");
  });

  it("gives the end, on the reader's clock", () => {
    vi.stubEnv("TZ", "America/New_York");

    expect(ipBlockedLabel(new Date("2026-12-13T11:00:00Z"))).toBe(
      "Bloquée jusqu'au 13 déc. 2026, 06:00",
    );
  });
});

describe("incidentIpLabel", () => {
  it("shows a verified IP (a pass's) as it is", () => {
    expect(incidentIpLabel({ ip: "203.0.113.9", ipVerified: true })).toBe(
      "203.0.113.9",
    );
  });

  it("marks an IP only the caller declared (a session's)", () => {
    expect(incidentIpLabel({ ip: "203.0.113.9", ipVerified: false })).toBe(
      "203.0.113.9 (annoncée, non vérifiée)",
    );
  });

  it("says when there is no IP, in the caller's words", () => {
    expect(incidentIpLabel({ ip: null, ipVerified: false })).toBe(
      "IP inconnue",
    );
    expect(incidentIpLabel({ ip: null, ipVerified: false }, "Inconnue")).toBe(
      "Inconnue",
    );
  });
});
