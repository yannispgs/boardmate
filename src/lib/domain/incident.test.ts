import { describe, expect, it } from "vitest";

import {
  incidentActionsLabel,
  incidentKindLabel,
  incidentStateLabel,
  ipBlockFailureMessage,
  ServerIpBlockError,
} from "./incident";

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
        actionsTaken: ["account_blocked", "sessions_closed", "ip_blocked"],
        processedAt: new Date(),
      }),
    ).toBe("Compte bloqué, sessions fermées, IP bloquée");
  });

  it("says when nothing was done", () => {
    expect(
      incidentActionsLabel({ actionsTaken: [], processedAt: new Date() }),
    ).toBe("Aucune action automatique");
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

  it("says it plainly otherwise", () => {
    expect(ipBlockFailureMessage(new Error("x"))).toBe(
      "Impossible de bloquer cette IP.",
    );
  });
});
