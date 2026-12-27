import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ErrorPage from "./error";
import GlobalError from "./global-error";
import NotFound from "./not-found";

// The error boundary cannot be reached from the e2e suite without breaking a
// page on purpose, so its markup is checked here: the sentence and the two
// ways out, and nothing of what was thrown.
const thrown = Object.assign(
  new Error('relation "games" does not exist at PostgrestClient.select'),
  { digest: "4021117358" },
);
const retry = () => {};

describe.each([
  ["error.tsx", ErrorPage],
  ["global-error.tsx", GlobalError],
])("%s", (_, Page) => {
  const html = renderToStaticMarkup(
    createElement(Page, { error: thrown, retry }),
  );

  it("says something went wrong, with a retry and a way home", () => {
    expect(html).toContain("Quelque chose s&#x27;est mal passé.");
    expect(html).toContain("Réessayer");
    expect(html).toContain('href="/"');
  });

  it("shows nothing of the error", () => {
    expect(html).not.toContain("relation");
    expect(html).not.toContain("Postgrest");
    expect(html).not.toContain("4021117358");
    expect(html).not.toContain("at ");
  });
});

describe("not-found.tsx", () => {
  it("says the page does not exist, with a way home and no retry", () => {
    const html = renderToStaticMarkup(createElement(NotFound));

    expect(html).toContain("Page introuvable.");
    expect(html).toContain('href="/"');
    expect(html).not.toContain("Réessayer");
  });
});
