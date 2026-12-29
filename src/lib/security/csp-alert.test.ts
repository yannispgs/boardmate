import { describe, expect, it } from "vitest";

import { cspAlertEmail } from "./csp-alert";
import type { CspViolation } from "./csp-report";

const VIOLATION: CspViolation = {
  directive: "img-src",
  blocked: "https://cdn.evil.example",
  page: "/games/[id]/…",
  source: null,
};
/** 19:41 in Paris. */
const AT = new Date("2026-12-28T18:41:00Z");
const DEFANGED = "déformées exprès";

const textOf = (fields: Partial<CspViolation>) =>
  cspAlertEmail({ ...VIOLATION, ...fields }, AT).text;

describe("cspAlertEmail", () => {
  it("says where, what and when, without a link", () => {
    const { subject, text, html } = cspAlertEmail(VIOLATION, AT);

    expect(subject).toBe("Boardmate — contenu bloqué (img-src)");
    expect(text).toContain("Page : /games/[id]/…\n");
    expect(text).toContain("Bloqué : https[://]cdn[.]evil[.]example\n");
    expect(text).toContain("Date : 28 décembre 2026 à 19:41\n");
    expect(html).toContain("<li>Page : /games/[id]/…</li>");
    expect(html).toContain("<li>Bloqué : https[://]cdn[.]evil[.]example</li>");

    for (const body of [text, html]) {
      expect(body).toContain(DEFANGED);
      expect(body).not.toContain("Venant de");
      expect(body).not.toMatch(/https?:|evil\.example|<a /);
    }
  });

  it("says which other site the code came from", () => {
    const text = textOf({ blocked: "eval", source: "https://third.example" });

    expect(text).toContain("Venant de : https[://]third[.]example\n");
    expect(text).toContain(DEFANGED);
  });

  it("escapes what the report chose in HTML", () => {
    const { html } = cspAlertEmail(
      { ...VIOLATION, blocked: "https://a&b'c" },
      AT,
    );

    expect(html).toContain("https[://]a&amp;b&#39;c");
  });

  it.each([
    ["script-src-elem", "Un script"],
    ["worker-src", "Un script"],
    ["style-src-attr", "Une image, un son, une police"],
    ["connect-src", "échanger des données"],
    ["form-action", "échanger des données"],
    ["frame-ancestors", "Un autre site a voulu afficher Boardmate"],
    ["frame-src", "La page a voulu charger"],
    ["base-uri", "détourner ses scripts"],
  ])("explains %s in plain words", (directive, words) => {
    expect(textOf({ directive })).toContain(words);
  });

  it("says that the browser does not name the site framing the app", () => {
    const text = textOf({ directive: "frame-ancestors", blocked: "self" });

    expect(text).toContain("Le navigateur ne dit pas lequel.");
    expect(text).not.toContain(DEFANGED);
  });

  it.each([
    ["script-src", 7],
    ["script-src-elem", 7],
    ["script-src-attr", 7],
    ["base-uri", 30],
    ["img-src", 30],
  ])("announces how long %s stays silent: %i days", (directive, days) => {
    expect(textOf({ directive })).toContain(`pendant ${days} jours`);
  });

  it("says when the page is not one of the app's", () => {
    expect(textOf({ page: "other" })).toContain("Page : inconnue de l'appli\n");
  });

  it.each([
    ["inline", "inline (code écrit dans la page)"],
    ["eval", "eval (code fabriqué par la page)"],
    ["wasm-eval", "wasm-eval (programme fabriqué par la page)"],
    ["data", "data (contenu écrit dans une adresse)"],
    ["blob", "blob (fichier fabriqué par la page)"],
    ["filesystem", "filesystem (fichier gardé par le navigateur)"],
    ["about", "about (page interne du navigateur)"],
    ["self", "Boardmate lui-même"],
    ["unusual", "adresse de forme inhabituelle (non affichée)"],
    ["other", "origine non précisée"],
  ])("puts %s in words, with no address to explain", (blocked, words) => {
    const text = textOf({ blocked });

    expect(text).toContain(`Bloqué : ${words}\n`);
    expect(text).not.toContain(DEFANGED);
  });
});
