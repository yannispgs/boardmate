import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ConsentCard } from "@/app/oauth/authorize/consent-card";

const REQUEST = {
  responseType: "code",
  clientId: "6f1c2c0e-6a0b-4c3e-9d0e-2f4a1b3c5d7e",
  redirectUri: "https://claude.ai/api/mcp/auth_callback?a=1",
  codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  codeChallengeMethod: "S256",
  state: 's t&u"<>é',
};

function render(props: Partial<Parameters<typeof ConsentCard>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(ConsentCard, {
      clientName: "Claude",
      email: "ana@example.com",
      host: "claude.ai",
      request: REQUEST,
      failed: false,
      action: () => undefined,
      ...props,
    }),
  );
}

/** The hidden fields of the form, as the browser would post them. */
function hiddenFields(markup: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [, name, value] of markup.matchAll(
    /<input type="hidden" name="([^"]+)" value="([^"]*)"\/>/g,
  )) {
    fields[name] = value
      .replaceAll("&quot;", '"')
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&#x27;", "'")
      .replaceAll("&amp;", "&");
  }
  return fields;
}

describe("ConsentCard", () => {
  it("shows a hostile client name as text, wrapped inside the card", () => {
    const name = "<img src=x onerror=alert(1)><script>alert(2)</script>".padEnd(
      100,
      "W",
    );
    expect(name).toHaveLength(100);

    const markup = render({ clientName: name });

    expect(markup).not.toContain("<img");
    // React adds a script of its own (form replay); the client's is not there.
    expect(markup).not.toContain("<script>alert");
    expect(markup).toContain(
      '<strong class="break-all">&lt;img src=x onerror=alert(1)&gt;&lt;script&gt;alert(2)&lt;/script&gt;',
    );
  });

  it("carries every parameter of the request in its form", () => {
    expect(hiddenFields(render())).toEqual({
      response_type: "code",
      client_id: REQUEST.clientId,
      redirect_uri: REQUEST.redirectUri,
      code_challenge: REQUEST.codeChallenge,
      code_challenge_method: "S256",
      state: REQUEST.state,
    });
  });

  it("carries no state when the client sent none", () => {
    const markup = render({ request: { ...REQUEST, state: undefined } });

    expect(markup).not.toContain('name="state"');
  });

  it("says so when the answer could not be saved", () => {
    expect(render()).not.toContain('role="alert"');
    expect(render({ failed: true })).toContain(
      "La réponse n&#x27;a pas pu être enregistrée. Réessaie.",
    );
  });
});
