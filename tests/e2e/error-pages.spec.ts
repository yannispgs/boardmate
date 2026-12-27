import { expect, test } from "@playwright/test";

/**
 * The error pages say one French sentence and nothing technical, and the
 * endpoint that collects the browser's errors answers nothing either (full
 * suite only — untagged).
 */

test("an unknown address says « Page introuvable. » and leads home", async ({
  page,
}) => {
  const response = await page.goto("/cette-page-n-existe-pas");

  expect(response?.status()).toBe(404);
  await expect(page.getByText("Page introuvable.")).toBeVisible();
  await expect(page.getByText(/404|could not be found|error/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Réessayer" })).toHaveCount(0);

  await page.getByRole("link", { name: "Retour à l'accueil" }).click();

  await expect(page).toHaveURL("/");
});

test("the error endpoint takes a report and echoes nothing back", async ({
  page,
}) => {
  const report = {
    context: "e2e",
    path: "/e2e",
    message: "e2e: a report that is only logged",
  };
  const post = (data: string, contentType = "application/json") =>
    page.request.post("/api/client-error", {
      data,
      headers: { "Content-Type": contentType },
      maxRedirects: 0,
    });

  const answers = [
    [await post(JSON.stringify(report)), 204],
    [await post(JSON.stringify(report), "text/plain"), 415],
    [await post("{ not json"), 400],
    [await post(JSON.stringify({ ...report, stack: "s".repeat(40_000) })), 413],
  ] as const;

  for (const [answer, status] of answers) {
    expect(answer.status()).toBe(status);
    expect(await answer.body()).toHaveLength(0);
  }
});
