import { expect, test } from "./noBo";
import { cleanup, configured, confirmEmail, newEmail, newPassword, notConfigured, signedUpUnconfirmed, userSession } from "./staging";

// An import goes on when they leave Me for another page of the journal (UX, 25 Dec). Next sends a server action to the page
// that's on the screen, and that page's server sends it on to Me's, where the import's actions are. In a browser run
// (the Web Tester, 25 Dec) none of the notes arrived.
test.skip(!configured, notConfigured);
test.describe.configure({ timeout: 90_000 });

const DAYS = [
  ["2025-03-03", "A walk before breakfast."],
  ["2025-03-04", "Tea with a friend."],
  ["2025-03-05", "An early night."],
];

test("leaving Me for Today while an import runs: its days and its notes all arrive", async ({ page }) => {
  const email = newEmail();
  const pass = newPassword();
  try {
    await signedUpUnconfirmed(email, pass);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(pass);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("tab-me").click();
    await expect(page).toHaveURL(/\/app\/me$/);

    // The import's first request (what's there already) waits until Today is on the screen, so the ones that write are sent
    // from there. `sent`: the page each action was sent to.
    let onToday!: () => void;
    const left = new Promise<void>((resolve) => (onToday = resolve));
    const sent: string[] = [];
    await page.route("**/app/me", async (route) => {
      if (route.request().method() === "POST") await left;
      await route.continue();
    });
    page.on("request", (r) => {
      if (r.method() === "POST" && r.headers()["next-action"]) sent.push(new URL(r.url()).pathname);
    });
    await page.getByTestId("import-file").setInputFiles({
      name: "export.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(`date,mood,note\n${DAYS.map(([date, note]) => `${date},4,"${note}"`).join("\n")}\n`),
    });
    await page.getByTestId("import-confirm").click();
    await expect(page.getByTestId("import-progress")).toBeVisible();
    await page.getByTestId("tab-today").click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    onToday();
    await expect.poll(() => sent, { message: "an action sent from Today", timeout: 30_000 }).toContain("/app");

    // What the account has, read as them.
    const { client } = await userSession(email, pass);
    const rows = async (table: "check_ins" | "entries", column: string) => {
      const { count, error } = await client.from(table).select(column, { count: "exact", head: true });
      if (error) throw new Error(`counting ${table} failed: ${error.message}`);
      return count;
    };
    await expect
      .poll(async () => ({ days: await rows("check_ins", "local_date"), notes: await rows("entries", "id") }), { message: "what arrived", timeout: 30_000 })
      .toEqual({ days: DAYS.length, notes: DAYS.length });
  } finally {
    await cleanup(email);
  }
});
