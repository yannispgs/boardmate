import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { deviceLabel } from "@/lib/domain/device-label";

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
    ipVerified: false,
    country: "FR",
    city: "Lyon",
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
    actionsTaken: ["account_blocked", "sessions_closed"],
    ...overrides,
  };
}

const ENV_KEYS = ["SITE_URL", "VERCEL_PROJECT_PRODUCTION_URL"] as const;
let previous: Record<string, string | undefined> = {};

beforeEach(() => {
  previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  process.env.SITE_URL = SITE;
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (previous[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous[key];
    }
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

  it("titles an out-of-app incident with nothing blocked « détectée », in both bodies", () => {
    const mail = alertEmail(
      incident({ kind: "out_of_app_login", actionsTaken: [] }),
    );

    expect(mail.subject).toBe("Boardmate — connexion hors de l'appli détectée");
    expect(mail.text).not.toContain("bloquée");
    expect(mail.html).toContain("connexion hors de l&#39;appli détectée");
  });

  it("links to the incident's page, in both bodies", () => {
    const mail = alertEmail(incident({ id: 1234 }));
    const link = `${SITE}/admin/incidents/1234`;

    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
  });

  it("does not double the slash of a site URL that ends with one", () => {
    process.env.SITE_URL = `${SITE}/`;

    expect(alertEmail(incident()).text).toContain(`${SITE}/admin/incidents/42`);
  });

  it("drops every trailing slash of the site URL", () => {
    process.env.SITE_URL = `${SITE}///`;

    expect(alertEmail(incident()).text).toContain(`${SITE}/admin/incidents/42`);
  });

  it("marks an IP the caller declared as « annoncée, non vérifiée »", () => {
    const mail = alertEmail(incident());

    expect(mail.text).toContain("IP : 203.0.113.9 (annoncée, non vérifiée)");
    expect(mail.html).toContain("203.0.113.9 (annoncée, non vérifiée)");
  });

  it("shows a verified IP as it is", () => {
    const mail = alertEmail(incident({ ipVerified: true }));

    expect(mail.text).toContain("IP : 203.0.113.9\n");
    expect(mail.text).not.toContain("non vérifiée");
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
    expect(text).toContain("ami@example[.]com");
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
    const { text } = alertEmail(
      incident({
        actionsTaken: [
          "account_blocked",
          "sessions_closed",
          "mcp_revoked",
          "ip_blocked",
        ],
      }),
    );
    expect(text).toContain("connexions Claude coupées");
    expect(text).toContain("compte bloqué jusqu'au déblocage");
    expect(text).toContain("sessions fermées");
    expect(text).toContain("IP bloquée");

    expect(
      alertEmail(incident({ kind: "foreign_login", actionsTaken: [] })).text,
    ).toContain("aucune, alerte seule");
  });

  it("names an unknown action as it is, an unknown account and device", () => {
    const { text } = alertEmail(
      incident({ actionsTaken: ["new_action"], email: null, userAgent: null }),
    );

    expect(text).toContain("new_action");
    expect(text).toContain("Compte visé : inconnu");
    expect(text).toContain(deviceLabel(null));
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

  it("falls back on Vercel's production domain without SITE_URL", () => {
    delete process.env.SITE_URL;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "boardmate.vercel.app";

    expect(alertEmail(incident()).text).toContain(
      "https://boardmate.vercel.app/admin/incidents/42",
    );
  });

  it("refuses to build a mail with neither, naming both", () => {
    delete process.env.SITE_URL;

    expect(() => alertEmail(incident())).toThrow(
      /SITE_URL.*VERCEL_PROJECT_PRODUCTION_URL/,
    );
  });

  it("defangs the address and browser the intruder chose, in both bodies", () => {
    const mail = alertEmail(
      incident({
        email: "victime@evil.example",
        userAgent: "Visit https://evil.example/login now",
      }),
    );

    for (const body of [mail.text, mail.html]) {
      expect(body).toContain("victime@evil[.]example");
      expect(body).toContain("https[://]evil[.]example/login");
      expect(body).not.toContain("evil.example");
      expect(body).not.toContain("https://evil");
    }
  });

  it("cuts a long user agent to 200 characters", () => {
    const { text } = alertEmail(incident({ userAgent: "A".repeat(5000) }));

    expect(text).toContain(`${"A".repeat(200)}…`);
    expect(text).not.toContain("A".repeat(201));
  });
});
