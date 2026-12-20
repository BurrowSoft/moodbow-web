import { test as base, type BrowserContext } from "@playwright/test";

export { expect } from "@playwright/test";

// The journeys never reach Bo's function on staging (UX and the Code Reviewer, 20 Dec 2026):
// even a status call can use the function's Anthropic key there, and CI mustn't depend on it.
// Every journey imports `test` from here. Its context, and any context a test makes with
// browser.newContext, answers /api/bo in the browser with the route's own "no answer", so the
// request never leaves the browser. A test that needs Bo stubs /api/bo on its page, and a
// page's route comes before its context's. Any /api/bo answer that came from a server fails
// the test, and each test that saw /api/bo prints its count to the log.

const isBo = (url: string) => new URL(url).pathname === "/api/bo";

type BoCount = { seen: number; here: number; server: number; checks: Promise<void>[] };

async function noBo(context: BrowserContext, counts: BoCount[]): Promise<void> {
  const count: BoCount = { seen: 0, here: 0, server: 0, checks: [] };
  counts.push(count);
  context.on("request", (request) => {
    if (isBo(request.url())) count.seen++;
  });
  context.on("response", (response) => {
    if (!isBo(response.url())) return;
    count.checks.push(
      response.serverAddr().then((addr) => {
        if (addr !== null) count.server++;
      }),
    );
  });
  await context.route("**/api/bo", async (route) => {
    count.here++;
    await route.fulfill({ contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify({ status: "no_answer" }) });
  });
}

export const test = base.extend<{ noStagingBo: void }>({
  noStagingBo: [
    async ({ context, browser }, run, testInfo) => {
      const counts: BoCount[] = [];
      await noBo(context, counts);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const made = await newContext(options);
        await noBo(made, counts);
        return made;
      };
      try {
        await run();
      } finally {
        browser.newContext = newContext;
      }
      await Promise.all(counts.flatMap((c) => c.checks));
      const seen = counts.reduce((n, c) => n + c.seen, 0);
      const here = counts.reduce((n, c) => n + c.here, 0);
      const server = counts.reduce((n, c) => n + c.server, 0);
      if (seen > 0) console.log(`[no-staging-bo] ${testInfo.title}: /api/bo ${seen}, answered here ${here}, by the test's own stub or not at all ${seen - here - server}, by a server ${server}`);
      if (server > 0) throw new Error(`${server} /api/bo answer(s) came from a server: the journeys must never reach Bo's function on staging`);
    },
    { auto: true },
  ],
});
