import { expect, type Page, test } from "@playwright/test";

const STATIC_HEADERS = {
  "x-frame-options": "DENY",
  "content-security-policy": "frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
};

/** The report-only policy messages the browser prints for each violation. */
function collectViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", message => {
    if (message.text().includes("Content Security Policy")) {
      violations.push(message.text());
    }
  });

  return violations;
}

test("sends the security headers, and a nonce the page's scripts carry", {
  tag: "@critical",
}, async ({ page }) => {
  const violations = collectViolations(page);
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};

  expect(headers).toMatchObject(STATIC_HEADERS);
  expect(headers["x-powered-by"]).toBeUndefined();
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["reporting-endpoints"]).toBe('csp-endpoint="/api/csp-report"');

  const policy = headers["content-security-policy-report-only"] ?? "";
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];

  expect(policy).toContain("default-src 'self'");
  expect(policy).toContain("report-uri /api/csp-report");
  expect(nonce).toBeTruthy();

  await expect(
    page.getByRole("link", { name: "Parties" }).first(),
  ).toBeVisible();

  // The scripts as served, not those in the page: what a nonced script loads
  // later (the error page's chunk) has no nonce, and 'strict-dynamic' allows it.
  const html = (await response?.text()) ?? "";
  const scripts = html.match(/<script\b[^>]*>/gi) ?? [];

  expect(scripts.length).toBeGreaterThan(0);
  expect(
    scripts.filter(script => !script.includes(`nonce="${nonce}"`)),
  ).toEqual([]);
  expect(violations).toEqual([]);
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("sends them on the redirect to the login page too", async ({
    request,
  }) => {
    const response = await request.get("/players", { maxRedirects: 0 });

    expect(response.status()).toBe(307);
    expect(response.headers()).toMatchObject(STATIC_HEADERS);
    expect(response.headers()["content-security-policy-report-only"]).toContain(
      "default-src 'self'",
    );
  });

  test("takes violation reports anonymously, and answers nothing", async ({
    request,
  }) => {
    const report = await request.post("/api/csp-report", {
      headers: { "content-type": "application/csp-report" },
      data: JSON.stringify({
        "csp-report": {
          "document-uri": "http://127.0.0.1/login",
          "violated-directive": "img-src",
          "blocked-uri": "http://evil.example/x.png",
        },
      }),
    });
    const junk = await request.post("/api/csp-report", { data: "{not json" });

    expect(report.status()).toBe(204);
    expect(await report.text()).toBe("");
    expect(junk.status()).toBe(204);
    expect(await junk.text()).toBe("");
  });
});
