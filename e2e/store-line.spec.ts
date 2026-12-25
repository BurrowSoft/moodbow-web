import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import conditions from "../content/conditions.json";
import { axeAtWidths } from "./axe";

// Welcome's store badge (decision 185), axe at 320 and 1280 px in en and pt-BR: contrast, the link's name,
// nothing serious or critical. The page draws it once play-live is met (group 5, app 1.4.0 on Google Play,
// 20 Nov), exactly once; before that there's no badge to check.
const messages = (locale: string) => JSON.parse(readFileSync(join(process.cwd(), "src", "messages", `${locale}.json`), "utf8")) as { home: Record<string, string> };

// Only once React has hydrated the column (issue #381), so axe reads the page as it stays. The column carries
// React's fiber key once it's hydrated, and the slides' button its props once their Suspense boundary is (the
// same check as journey.spec's #284 fix). After that nothing re-renders the column's children.
async function hydrated(page: Page) {
  // Functions passed to evaluate run in the page, so each takes its prefix as an argument.
  const hasKey = (el: Element, prefix: string) => Object.keys(el).some((key) => key.startsWith(prefix));
  await expect.poll(() => page.getByTestId("welcome-column").evaluate(hasKey, "__reactFiber"), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => page.locator("[data-testid=welcome-next], [data-testid=welcome-start]").first().evaluate(hasKey, "__reactProps"), { timeout: 15_000 }).toBe(true);
}

for (const [route, locale] of [["", "en"], ["/pt-br", "pt-br"]] as const) {
  test(`axe: Welcome's Google Play badge (${locale}), at 320 and 1280 px`, async ({ page, browserName }, testInfo) => {
    test.skip(browserName !== "chromium" || testInfo.project.name !== "desktop", "axe once is enough");
    test.skip(!conditions["play-live"].met, "no badge before the listing is public");
    const h = messages(locale).home;
    await axeAtWidths(page, `Welcome store badge (${locale})`, async () => {
      await page.goto(`${route}/welcome`);
      await hydrated(page);
      // One, with the Play link by its name.
      await expect(page.getByTestId("welcome-stores")).toHaveCount(1);
      await expect(page.getByTestId("welcome-stores")).toBeVisible();
      await expect(page.getByTestId("welcome-stores").getByRole("link", { name: h.storeBadgePlay })).toHaveAttribute("href", /^https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.burrowsoft\.moodbow/);
    });
  });
}
