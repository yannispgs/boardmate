import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type AlertIncident, alertEmail } from "./alert-email";

const SITE = "https://boardmate.example";

function incident(overrides: Partial<AlertIncident> = {}): AlertIncident {
  return {
    id: 42,
    kind: "out_of_app_login",
    // 13 Dec 2026, 14:05 UTC — 15:05 in Paris (winter time).
    occurredAt: "2026-12-13T14:05:00Z",
    email: "ami@example.com",
    ip: "203.0.113.9",
    country: "FR",
    city: "Lyon",
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
    actionsTaken: ["account_blocked", "sessions_closed", "ip_blocked"],
    ...overrides,
  };
}

let previousSite: string | undefined;

beforeEach(() => {
  previousSite = process.env.NEXT_PUBLIC_SITE_URL;
  process.env.NEXT_PUBLIC_SITE_URL = SITE;
});

afterEach(() => {
  if (previousSite === undefined) {
    delete process.env.NEXT_PUBLIC_SITE_URL;
  } else {
    process.env.NEXT_PUBLIC_SITE_URL = previousSite;
  }
});

describe("alertEmail", () => {
  it.each([
    ["out_of_app_login", "Boardmate — connexion hors de l'appli bloquée"],
    ["blocked_ip_login", "Boardmate — tentative depuis une IP bloquée"],
    ["foreign_login", "Boardmate — connexion depuis l'étranger"],
    ["internal_refusal", "Boardmate — connexion refusée par erreur"],
  ] as const)("titles a %s incident « %s »", (kind, subject) => {
    expect(alertEmail(incident({ kind })).subject).toBe(subject);
  });

  it("links to the incident's page, in both bodies", () => {
    const mail = alertEmail(incident({ id: 1234 }));
    const link = `${SITE}/admin/incidents/1234`;

    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
  });

  it("does not double the slash of a site URL that ends with one", () => {
    process.env.NEXT_PUBLIC_SITE_URL = `${SITE}/`;

    expect(alertEmail(incident()).text).toContain(`${SITE}/admin/incidents/42`);
  });

  it("says « IP inconnue » when the incident has no IP", () => {
    const mail = alertEmail(incident({ ip: null }));

    expect(mail.text).toContain("IP inconnue");
    expect(mail.html).toContain("IP inconnue");
  });

  it("gives the date in Paris time, the account, IP, place and device", () => {
    const { text } = alertEmail(incident());

    expect(text).toContain("13 décembre 2026");
    expect(text).toContain("15:05");
    expect(text).toContain("ami@example.com");
    expect(text).toContain("203.0.113.9");
    expect(text).toContain("FR");
    expect(text).toContain("Lyon");
    expect(text).toContain("iPhone · Safari");
  });

  it("leaves out the country and city lines when they are not known", () => {
    const { text, html } = alertEmail(incident({ country: null, city: null }));

    expect(text).not.toMatch(/Pays|Ville/);
    expect(html).not.toMatch(/Pays|Ville/);
  });

  it("lists the actions taken, or says none was", () => {
    const { text } = alertEmail(incident());
    expect(text).toContain("compte bloqué jusqu'au déblocage");
    expect(text).toContain("sessions fermées");
    expect(text).toContain("IP bloquée");

    expect(
      alertEmail(incident({ kind: "foreign_login", actionsTaken: [] })).text,
    ).toContain("aucune, alerte seule");
  });

  it("escapes what the intruder chose (address, browser) in the HTML", () => {
    const { html } = alertEmail(
      incident({
        email: "<b>x</b>@example.com",
        userAgent: '<script>alert("x")</script>',
      }),
    );

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("refuses to build a mail without NEXT_PUBLIC_SITE_URL, saying so", () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;

    expect(() => alertEmail(incident())).toThrow(/NEXT_PUBLIC_SITE_URL/);
  });
});
