import { expect, test } from "./noBo";
import exactList from "../../src/lib/safety/exactList.json";
import italian from "../../src/messages/it.json";
import { cleanup, configured, confirmEmail, grantPlusTrial, newEmail, newPassword, notConfigured, plusOnStaging, signedUpUnconfirmed } from "./staging";

// The typo rule's part of the word list comes after the page (src/lib/safety/useWordCheck.ts). The
// test brings a part of its own, with no exception words: then a harmless line of ours counts as a
// mistake, and no phrase of the list is typed here or kept from a failed run.
test.skip(!configured, notConfigured);
test.describe.configure({ timeout: 120_000 });

const PART = "**/word-typos.json";
const LINE = italian.letters.deleteBody;
const part = (version: number) => ({ version, typos: { word: 4, phrase: 8, single: 7, exempt: {} } });

test("the word check: its later part opens the card for a letter just saved; the real one knows the words, one of another version does nothing", async ({ page }) => {
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: letters can't be written there");
  const box = page.getByTestId("letter-text");
  const card = page.getByTestId("safety-card");
  const email = newEmail();
  const pass = newPassword();
  const write = async () => {
    await page.goto("/app/me/letters");
    // Only once React has the box: what's typed before that is lost (the server drew it first).
    await expect.poll(() => box.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))), { timeout: 15_000 }).toBe(true);
    await box.fill(LINE);
    await page.getByTestId("letter-save").click();
    await expect(page.getByTestId("letter-saved")).not.toBeEmpty({ timeout: 20_000 });
    await expect(box).toHaveValue("");
  };
  try {
    await signedUpUnconfirmed(email, pass);
    await confirmEmail(email);
    await grantPlusTrial(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(pass);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });

    await test.step("the real part is there, of the same version as the page's list", async () => {
      const served = await page.request.get("/word-typos.json");
      expect(served.status()).toBe(200);
      expect(((await served.json()) as { version: number }).version).toBe(exactList.version);
    });

    await test.step("it arrives after the save: the card opens by itself, and stays", async () => {
      let send = () => {};
      const held = new Promise<void>((done) => (send = done));
      await page.route(PART, async (route) => {
        await held;
        await route.fulfill({ json: part(exactList.version) });
      });
      await write();
      await expect(card).toHaveCount(0);
      send();
      await expect(card).toBeVisible();
      await page.waitForTimeout(500);
      await expect(card).toBeVisible();
      await page.unroute(PART);
    });

    await test.step("the same line with the real part: its words are exceptions, no card", async () => {
      const arrived = page.waitForResponse((r) => r.url().endsWith("/word-typos.json"));
      await write();
      // 304: the browser has it from the steps before.
      expect([200, 304]).toContain((await arrived).status());
      await page.waitForTimeout(500);
      await expect(card).toHaveCount(0);
    });

    await test.step("another version, as after a deploy: saved as always, no card", async () => {
      let answered = 0;
      await page.route(PART, async (route) => {
        await route.fulfill({ json: part(exactList.version + 1) });
        answered++;
      });
      await write();
      await expect.poll(() => answered).toBeGreaterThan(0);
      await page.waitForTimeout(500);
      await expect(card).toHaveCount(0);
    });
  } finally {
    await cleanup(email);
  }
});
