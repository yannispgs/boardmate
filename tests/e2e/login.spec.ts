import { uniqueEmail } from "./utils/auth";
import {
  clearMailbox,
  hasMailFor,
  waitForLoginCode,
  waitForLoginLink,
} from "./utils/mailpit";
import {
  accountExists,
  adminClient,
  createAdminAccount,
} from "./utils/supabase";
import { expect, test } from "./utils/test";

// These run unauthenticated: drop the shared session for this file.
test.use({ storageState: { cookies: [], origins: [] } });

test("redirects unauthenticated visitors to the login page", {
  tag: "@critical",
}, async ({ page }) => {
  await page.goto("/players");

  await expect(page).toHaveURL("/login?next=%2Fplayers");
  await expect(page.getByLabel("Adresse e-mail")).toBeVisible();
});

test("asks nothing of the account while signed out", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());

    if (pathname.startsWith("/rest/v1/") || pathname === "/api/client-error") {
      calls.push(pathname);
    }
  });

  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(uniqueEmail("e2e-quiet"));
  await page.getByRole("button", { name: "Recevoir un code" }).click();

  // The form works before the page is hydrated; its countdown only moves after,
  // once the effects of the page have run.
  await expect(
    page.getByRole("button", { name: /Renvoyer le code \(4:5[0-8]\)/ }),
  ).toBeVisible();

  expect(calls).toEqual([]);
});

test("rejects an invalid login code", { tag: "@critical" }, async ({
  page,
}) => {
  await clearMailbox();

  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(uniqueEmail("e2e-badcode"));
  await page.getByRole("button", { name: "Recevoir un code" }).click();

  await expect(page.getByText("Entre ton code")).toBeVisible();

  await page.getByLabel("Code de connexion").fill("000000");
  await page.getByRole("button", { name: "Se connecter" }).click();

  await expect(page.getByText(/Code invalide/)).toBeVisible();
});

test("never mails, nor registers, an address without an account", async ({
  page,
}) => {
  await clearMailbox();

  const unknown = uniqueEmail("e2e-unknown");
  const known = uniqueEmail("e2e-known");
  await createAdminAccount(known);

  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(unknown);
  await page.getByRole("button", { name: "Recevoir un code" }).click();

  // Same screen as an address that does have an account: nothing here says
  // whether it does.
  await expect(page.getByText("Entre ton code")).toBeVisible();

  // The known address is the yardstick: once *its* code has landed, the
  // catcher has had every chance to be holding one for the other.
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(known);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await waitForLoginCode(known);

  expect(await hasMailFor(unknown)).toBe(false);
  expect(await accountExists(unknown)).toBe(false);
});

test("shows the code screen of the corrected address after « Changer d'adresse »", async ({
  page,
}) => {
  const wrong = uniqueEmail("e2e-wrong");
  const right = uniqueEmail("e2e-right");
  const userId = await createAdminAccount(right);
  await clearMailbox();

  try {
    await page.goto("/login");
    await page.getByLabel("Adresse e-mail").fill(wrong);
    await page.getByRole("button", { name: "Recevoir un code" }).click();
    await expect(page.getByText("Entre ton code")).toBeVisible();
    await expect(page.getByText(wrong)).toBeVisible();

    await page.getByRole("button", { name: "Changer d'adresse" }).click();
    await page.getByLabel("Adresse e-mail").fill(right);
    await page.getByRole("button", { name: "Recevoir un code" }).click();

    // The screen of the new address, with a countdown of its own.
    await expect(page.getByText(right)).toBeVisible();
    await expect(page.getByText(wrong)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Renvoyer le code \([45]:\d{2}\)/ }),
    ).toBeDisabled();

    await page
      .getByLabel("Code de connexion")
      .fill(await waitForLoginCode(right));
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL("/");
  } finally {
    await adminClient().auth.admin.deleteUser(userId);
  }
});

test("brings a visitor back to the page they were turned away from", async ({
  page,
}) => {
  const email = uniqueEmail("e2e-next");
  const userId = await createAdminAccount(email);
  await clearMailbox();

  try {
    await page.goto("/players?tab=all");
    await expect(page).toHaveURL(/\/login\?next=/);

    await page.getByLabel("Adresse e-mail").fill(email);
    await page.getByRole("button", { name: "Recevoir un code" }).click();
    await expect(page.getByText("Entre ton code")).toBeVisible();

    await page
      .getByLabel("Code de connexion")
      .fill(await waitForLoginCode(email));
    await page.getByRole("button", { name: "Se connecter" }).click();

    await expect(page).toHaveURL("/players?tab=all");
  } finally {
    await adminClient().auth.admin.deleteUser(userId);
  }
});

test("signs in through the link of the login mail, with the gate on", {
  tag: "@critical",
}, async ({ page }) => {
  const email = uniqueEmail("e2e-link");
  const userId = await createAdminAccount(email);
  await clearMailbox();

  try {
    await page.goto("/login");
    await page.getByLabel("Adresse e-mail").fill(email);
    await page.getByRole("button", { name: "Recevoir un code" }).click();
    await expect(page.getByText("Entre ton code")).toBeVisible();

    // Same browser: it holds the PKCE verifier the code request left behind.
    await page.goto(await waitForLoginLink(email));

    await expect(page).toHaveURL("/");
    await expect(
      page.getByRole("button", { name: "Se connecter" }),
    ).toHaveCount(0);

    // The session went through the gate on a pass the server deposited for
    // the link's code — the account was found by the code, not the address.
    const { data } = await adminClient()
      .from("login_passes")
      .select("via, consumed_at")
      .eq("user_id", userId);
    expect(data).toEqual([
      expect.objectContaining({ via: "link", consumed_at: expect.any(String) }),
    ]);
  } finally {
    await adminClient().auth.admin.deleteUser(userId);
  }
});

test("shows « Accès bloqué » in place of any page to a blocked IP", async ({
  request,
}) => {
  // A documentation address (RFC 5737), as the visitor's first hop.
  const ip = "203.0.113.60";
  const db = adminClient();
  await db.from("blocked_ips").upsert({ ip, reason: "e2e" });

  try {
    for (const path of ["/players", "/login", "/acces-bloque"]) {
      const res = await request.get(path, {
        headers: { "x-forwarded-for": ip },
        maxRedirects: 0,
      });
      expect(res.status()).toBe(200);
      expect(await res.text()).toContain("Accès bloqué.");
    }

    // Anybody else still gets the login page.
    const other = await request.get("/login");
    expect(await other.text()).not.toContain("Accès bloqué.");
  } finally {
    await db.from("blocked_ips").delete().eq("ip", ip);
  }
});
