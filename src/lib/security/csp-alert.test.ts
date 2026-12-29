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
  it("says where, what and when, with nothing to click", () => {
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

  it.each([
    ["inline", "inline (code écrit dans la page)"],
    ["eval", "eval (code fabriqué par la page)"],
    ["wasm-eval", "wasm-eval (programme fabriqué par la page)"],
    ["data", "data (contenu écrit dans une adresse)"],
    ["blob", "blob (fichier fabriqué par la page)"],
    ["filesystem", "filesystem (fichier gardé par le navigateur)"],
    ["about", "about (page interne du navigateur)"],
    ["other", "origine non précisée"],
  ])("puts %s in words, with no address to explain", (blocked, words) => {
    const text = textOf({ blocked });

    expect(text).toContain(`Bloqué : ${words}\n`);
    expect(text).not.toContain(DEFANGED);
  });
});
