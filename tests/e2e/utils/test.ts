import { type BrowserContext, test as base, expect } from "@playwright/test";

export * from "@playwright/test";

interface Fixtures {
  /**
   * What the Content-Security-Policy blocked so far. Must be empty when the
   * test ends: a test that provokes a violation takes it out
   * (`cspViolations.splice(0)`) to check it.
   */
  cspViolations: string[];
}

/**
 * The suite's own `test`: Playwright's, which also fails when a page breaks
 * the Content-Security-Policy. Browsers print each violation in the console,
 * so every screen a journey crosses is checked at no cost — in the contexts a
 * test opens by itself too. Import `test` and `expect` from here.
 */
export const test = base.extend<Fixtures>({
  cspViolations: [
    async ({ browser, context }, use) => {
      const violations: string[] = [];
      const watch = (opened: BrowserContext) => {
        opened.on("console", message => {
          if (message.text().includes("Content Security Policy")) {
            violations.push(`${message.page()?.url()}: ${message.text()}`);
          }
        });
      };

      watch(context);
      browser.on("context", watch);
      await use(violations);
      browser.off("context", watch);

      expect(violations, "Content-Security-Policy violations").toEqual([]);
    },
    { auto: true },
  ],
});
