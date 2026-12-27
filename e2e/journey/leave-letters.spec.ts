import type { Dialog, Page } from "@playwright/test";
import { expect, test } from "./noBo";
import { cleanup, configured, confirmEmail, grantPlusTrial, newEmail, newPassword, notConfigured, plusOnStaging, signedUpUnconfirmed, userSession } from "./staging";

// "Leave without saving?" in Letters, in a real browser (UX, 27 Dec): every way out of the page that asks, the ones that
// don't, and one letter saved. The browser's Back button isn't here: it doesn't ask yet.
test.skip(!configured, notConfigured);
test.describe.configure({ timeout: 180_000 });

const LETTERS = /\/app\/me\/letters$/;
const WORDS = "Buy oranges on Tuesday.\nThe garden had three red tomatoes, and the soup was good.";
// What is clicked, and the page it goes to.
const TAB = ["tab-timeline", /\/app\/timeline$/] as const;
const LINK = ["footer-moodbow-plus", /\/help\/moodbow-plus$/] as const;
const BACK = ["nav-back", /\/app\/me$/] as const;

const box = (page: Page) => page.getByTestId("letter-text");
const question = (page: Page) => page.getByTestId("letter-leave");

// Only once React has the box: what's typed before that is lost (the server drew it first).
async function open(page: Page) {
  await page.goto("/app/me/letters");
  await expect(box(page)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => box(page).evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))), { timeout: 15_000 }).toBe(true);
  await expect(box(page)).toHaveValue("");
}

// Real keys: with fill() alone Chrome doesn't ask before a reload.
async function type(page: Page, words = WORDS) {
  await box(page).click();
  await page.keyboard.type(words);
  await expect(box(page)).toHaveValue(words);
}

// Still on the page, every character there.
async function stayed(page: Page) {
  await expect(question(page)).toHaveCount(0);
  await expect(page).toHaveURL(LETTERS);
  await expect(box(page)).toHaveValue(WORDS);
}

async function asked(page: Page) {
  await expect(question(page)).toBeVisible();
  // Time for a page change that should not come.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(LETTERS);
  await expect(box(page)).toHaveValue(WORDS);
  await expect(page.getByTestId("letter-keep-editing")).toBeFocused();
}

async function keepEditing(page: Page) {
  await page.getByTestId("letter-keep-editing").click();
  await stayed(page);
}

async function gone(page: Page, to: RegExp) {
  await expect(page).toHaveURL(to, { timeout: 20_000 });
  await expect(question(page)).toHaveCount(0);
  await expect(box(page)).toHaveCount(0);
}

async function leave(page: Page, to: RegExp) {
  await page.getByTestId("letter-leave-anyway").click();
  await gone(page, to);
}

test("Letters: leaving with unsaved words asks, by every way out; nothing written or saved, it doesn't", async ({ page }) => {
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: letters can't be written there");
  const email = newEmail();
  const pass = newPassword();
  try {
    await signedUpUnconfirmed(email, pass);
    await confirmEmail(email);
    await grantPlusTrial(email);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(pass);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });

    for (const [name, [id, to]] of [["a tab", TAB], ["a link", LINK], ["the page's own Back", BACK]] as const) {
      await test.step(`${name}: asks, Keep editing stays, Leave goes`, async () => {
        await open(page);
        await type(page);
        await page.getByTestId(id).click();
        await asked(page);
        await keepEditing(page);
        if (id === TAB[0]) {
          await page.getByTestId(id).click();
          await asked(page);
          await page.keyboard.press("Escape");
          await stayed(page);
        }
        await page.getByTestId(id).click();
        await asked(page);
        await leave(page, to);
      });
    }

    await test.step("in again from Me: the words are gone, as they chose", async () => {
      await page.getByTestId("me-letters").click();
      await expect(page).toHaveURL(LETTERS, { timeout: 20_000 });
      await expect(box(page)).toHaveValue("");
    });

    await test.step("typed and removed, only spaces, nothing typed: no question", async () => {
      await open(page);
      await type(page, "Oranges");
      for (let i = 0; i < "Oranges".length; i++) await page.keyboard.press("Backspace");
      await expect(box(page)).toHaveValue("");
      await page.getByTestId(TAB[0]).click();
      await gone(page, TAB[1]);

      await open(page);
      await type(page, "   ");
      await page.getByTestId(LINK[0]).click();
      await gone(page, LINK[1]);

      await open(page);
      await page.getByTestId(BACK[0]).click();
      await gone(page, BACK[1]);
    });

    await test.step("the shortcut t asks too", async () => {
      await open(page);
      await type(page);
      // On Save, not in the box, where t is a letter.
      await page.getByTestId("letter-save").focus();
      await page.keyboard.press("t");
      await asked(page);
      await keepEditing(page);
      await page.getByTestId("letter-save").focus();
      await page.keyboard.press("t");
      await asked(page);
      await leave(page, TAB[1]);
    });

    await test.step("a reload: the browser's own question, and Stay keeps the words", async () => {
      await open(page);
      await type(page);
      const dialogs: string[] = [];
      const stay = (dialog: Dialog) => {
        dialogs.push(dialog.type());
        void dialog.dismiss();
      };
      page.on("dialog", stay);
      await page.evaluate(() => {
        window.setTimeout(() => window.location.reload(), 0);
      });
      await expect.poll(() => dialogs, { timeout: 15_000 }).toEqual(["beforeunload"]);
      await page.waitForTimeout(1_000);
      expect(dialogs, "asked once").toEqual(["beforeunload"]);
      await stayed(page);
      page.off("dialog", stay);
    });

    // The same words go on to the help card, which is opened and closed only.
    await test.step("help opens at once, with no question; the words are there after it", async () => {
      await page.getByTestId("letters-get-help").click();
      await expect(page.getByTestId("safety-card")).toBeVisible();
      await stayed(page);
      await page.getByTestId("safety-close").click();
      await expect(page.getByTestId("safety-card")).toHaveCount(0);
      await stayed(page);
      await page.getByTestId(TAB[0]).click();
      await asked(page);
      await leave(page, TAB[1]);
    });

    await test.step("saved once: the box is empty, and the tab doesn't ask", async () => {
      await open(page);
      await type(page);
      await page.getByTestId(TAB[0]).click();
      await asked(page);
      await keepEditing(page);
      await page.getByTestId("letter-save").click();
      await expect(page.getByTestId("letter-saved")).not.toBeEmpty({ timeout: 20_000 });
      await expect(box(page)).toHaveValue("");
      await expect(page.getByTestId("letter")).toHaveCount(1);
      await page.getByTestId(TAB[0]).click();
      await gone(page, TAB[1]);
      const { client } = await userSession(email, pass);
      const { count, error } = await client.from("letters").select("id", { count: "exact", head: true });
      if (error) throw new Error(`counting the letters failed: ${error.message}`);
      expect(count, "letters in the account").toBe(1);
    });

    await test.step("on a phone: both buttons whole, and high enough for a thumb", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page);
      await type(page);
      await page.getByTestId(TAB[0]).click();
      await asked(page);
      for (const id of ["letter-keep-editing", "letter-leave-anyway"]) {
        await expect(page.getByTestId(id), id).toBeInViewport({ ratio: 1 });
        expect(Math.round((await page.getByTestId(id).boundingBox())?.height ?? 0), `${id}: height`).toBeGreaterThanOrEqual(44);
      }
      await keepEditing(page);
      await page.getByTestId(TAB[0]).click();
      await asked(page);
      await leave(page, TAB[1]);
    });
  } finally {
    await cleanup(email);
  }
});
