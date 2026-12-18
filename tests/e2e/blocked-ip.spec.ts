import { expect, test } from "@playwright/test";

import { adminClient } from "./utils/supabase";

// A documentation address (RFC 5737), used by no other journey.
const BLOCKED_IP = "203.0.113.61";

test("a blocked IP with a valid session sees « Accès bloqué » and nothing of the account", async ({
  page,
  baseURL,
}) => {
  const db = adminClient();
  await db.from("blocked_ips").upsert({ ip: BLOCKED_IP, reason: "e2e" });

  // Only the app's own requests come from the blocked IP: the browser's calls
  // to the local Supabase must not, or the shared session's refresh would be
  // refused by the login gate and the account it belongs to reacted upon.
  await page.route(`${baseURL}/**`, route =>
    route.continue({
      headers: { ...route.request().headers(), "x-forwarded-for": BLOCKED_IP },
    }),
  );

  try {
    await page.goto("/players");

    await expect(page).toHaveURL("/players");
    await expect(page.getByText("Accès bloqué.")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Navigation principale" }),
    ).toHaveCount(0);
    await expect(page.getByText(/@example\.com/)).toHaveCount(0);
  } finally {
    await page.unrouteAll();
    await db.from("blocked_ips").delete().eq("ip", BLOCKED_IP);
  }
});
