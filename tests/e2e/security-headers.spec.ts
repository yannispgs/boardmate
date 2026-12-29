import { expect, test } from "./utils/test";

/** On every response, whoever sends it. */
const STATIC_HEADERS = {
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
};

test("enforces the policy, with a nonce every script of the page carries", {
  tag: "@critical",
}, async ({ page }) => {
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};

  expect(headers).toMatchObject(STATIC_HEADERS);
  expect(headers["x-powered-by"]).toBeUndefined();
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["reporting-endpoints"]).toBe('csp-endpoint="/api/csp-report"');
  expect(headers["content-security-policy-report-only"]).toBeUndefined();

  // One policy only: a second one would be joined to it by a comma.
  const policy = headers["content-security-policy"] ?? "";
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];

  expect(policy).toMatch(/^default-src 'self'; script-src [^,]+$/);
  expect(policy).toContain("frame-ancestors 'none'");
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
});

test("blocks a script injected in the page, and the app still runs", {
  tag: "@critical",
}, async ({ page, cspViolations }) => {
  // What a hole in the app would let someone slip into its HTML.
  await page.route("**/tools/wheel", async route => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: html.replace(
        "</head>",
        "<script>window.injected = 'inline'</script></head>",
      ),
    });
  });

  await page.goto("/tools/wheel");
  await expect.poll(() => cspViolations.length).toBe(1);

  expect(await page.evaluate(() => "injected" in window)).toBe(false);
  expect(cspViolations.splice(0)[0]).toContain("script-src");

  // Hydrated all the same: a client-side navigation goes through.
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await page.getByRole("link", { name: "Parties" }).first().click();
  await expect(page).toHaveURL(/\/games$/);

  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
});

test("lets the sounds and the live updates through", async ({ page }) => {
  // Live updates: the list opens a WebSocket to Supabase, which answers.
  const answered = page
    .waitForEvent("websocket")
    .then(socket => socket.waitForEvent("framereceived"));
  await page.goto("/boardgames");
  await answered;

  // The sounds, loaded as the play screen does: fetched, not through a media
  // element. It swallows a failure, so no journey would notice.
  const sizes = await page.evaluate(() =>
    Promise.all(
      ["/sounds/beep.mp3", "/sounds/ring.mp3"].map(async url => {
        const response = await fetch(url);
        const bytes = await response.arrayBuffer();

        return response.ok ? bytes.byteLength : 0;
      }),
    ),
  );

  expect(Math.min(...sizes)).toBeGreaterThan(0);
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("sends them on the redirect to the login page too", async ({
    request,
  }) => {
    // `/no-such-file.png` is a page as well: a 404, once signed in.
    for (const path of ["/players", "/no-such-file.png"]) {
      const response = await request.get(path, { maxRedirects: 0 });

      expect(response.status()).toBe(307);
      expect(response.headers()).toMatchObject(STATIC_HEADERS);
      expect(response.headers()["content-security-policy"]).toContain(
        "'strict-dynamic'",
      );
    }
  });

  test("gives the files a policy of their own", async ({ request }) => {
    for (const path of [
      "/icon.svg",
      "/favicon.ico",
      "/manifest.webmanifest",
      "/pwa/icon-192.png",
      "/sounds/beep.mp3",
    ]) {
      const response = await request.get(path, { maxRedirects: 0 });
      const headers = response.headers();

      expect(response.status(), path).toBe(200);
      expect(headers).toMatchObject(STATIC_HEADERS);
      expect(headers["content-security-policy"]).toMatch(
        /^default-src 'self'; style-src [^,]+$/,
      );
    }
  });

  test("reports nothing from the 404 page of a missing file", {
    tag: "@critical",
  }, async ({ page, cspViolations }) => {
    const reports: string[] = [];
    page.on("request", request => {
      if (request.url().endsWith("/api/csp-report")) {
        reports.push(request.url());
      }
    });

    for (const path of ["/pwa/nope", "/sounds/nope.mp3"]) {
      await page.goto(path);
      await expect.poll(() => cspViolations.length).toBeGreaterThan(0);
      await page.waitForLoadState("networkidle");
      cspViolations.splice(0);
    }

    expect(reports).toEqual([]);
  });

  test("takes violation reports anonymously, and answers nothing", {
    tag: "@critical",
  }, async ({ request, baseURL }) => {
    const report = await request.post("/api/csp-report", {
      headers: { "content-type": "application/csp-report" },
      data: JSON.stringify({
        "csp-report": {
          "document-uri": `${baseURL}/login`,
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
