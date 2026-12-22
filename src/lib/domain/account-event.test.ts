import { describe, expect, it } from "vitest";

import {
  accountEventLabel,
  accountEventPlace,
  isAccountEventKind,
} from "./account";

describe("accountEventLabel", () => {
  it.each([
    ["login", "Connexion"],
    ["email_changed", "Adresse modifiée"],
    ["session_revoked", "Appareil déconnecté"],
    ["mcp_connected", "Claude connecté"],
    ["mcp_revoked", "Connexion Claude révoquée"],
    ["account_blocked", "Compte bloqué"],
    ["account_unblocked", "Compte débloqué"],
  ] as const)("%s → %s", (kind, label) => {
    expect(accountEventLabel({ kind, detail: {} })).toBe(label);
  });

  it("says when the owner signed the device out", () => {
    expect(
      accountEventLabel({ kind: "session_revoked", detail: { by: "owner" } }),
    ).toBe("Appareil déconnecté par l'administrateur");
    expect(
      accountEventLabel({ kind: "session_revoked", detail: { by: "self" } }),
    ).toBe("Appareil déconnecté");
  });

  it("says when the owner cut a Claude connection off", () => {
    expect(
      accountEventLabel({ kind: "mcp_revoked", detail: { by: "owner" } }),
    ).toBe("Connexion Claude révoquée par l'administrateur");
    expect(
      accountEventLabel({ kind: "mcp_revoked", detail: { by: "auto" } }),
    ).toBe("Connexion Claude révoquée");
  });
});

describe("accountEventPlace", () => {
  it("names the city and the country", () => {
    expect(accountEventPlace({ city: "Lyon", country: "FR" })).toBe(
      "Lyon, France",
    );
  });

  it("falls back to what is known", () => {
    expect(accountEventPlace({ city: null, country: "BE" })).toBe("Belgique");
    expect(accountEventPlace({ city: "Lyon", country: null })).toBe("Lyon");
  });

  it("says when nothing is known", () => {
    expect(accountEventPlace({ city: null, country: null })).toBe(
      "Lieu inconnu",
    );
  });

  it("keeps a country code it cannot name", () => {
    expect(accountEventPlace({ city: null, country: "??" })).toBe("??");
  });
});

describe("isAccountEventKind", () => {
  it("knows the journal's kinds", () => {
    expect(isAccountEventKind("login")).toBe(true);
    expect(isAccountEventKind("account_unblocked")).toBe(true);
  });

  it("rejects anything else, null included", () => {
    expect(isAccountEventKind(null)).toBe(false);
    expect(isAccountEventKind("mystery")).toBe(false);
    expect(isAccountEventKind("toString")).toBe(false);
  });
});
