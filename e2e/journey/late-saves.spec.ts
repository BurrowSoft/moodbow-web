import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { SHARE_CONSENT_VERSION } from "../../src/lib/share/shareLinks";
import { expect, test } from "./noBo";
import { cleanup, configured, confirmEmail, newEmail, newPassword, notConfigured, signedUpUnconfirmed, userSession } from "./staging";

// A page's requests go out one at a time. One that waits while they leave is sent from the page they went to, whose server
// has to pass it on to the page that can answer it (UX, 25 Dec). It never arrived, and nobody was told: a link they had
// stopped stayed open, an entry they had deleted was still there. The import has its own test (import-leave.spec.ts).
test.skip(!configured, notConfigured);
test.describe.configure({ timeout: 90_000 });

// An account of its own, signed in here and in a client that reads what it has.
async function signedIn(page: Page, email: string) {
  const pass = newPassword();
  await signedUpUnconfirmed(email, pass);
  await confirmEmail(email);
  await page.goto("/sign-in");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(pass);
  await page.locator("main form button[type=submit]").first().click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
  await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
  return (await userSession(email, pass)).client;
}

// The requests a page's buttons send: the first one from `path` never gets an answer (it stands for a slow one, and never
// reaches the server), so whatever comes after it waits. sent: the page each one went to.
async function firstNeverAnswered(page: Page, path: RegExp) {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) sent.push(new URL(r.url()).pathname);
  });
  let first = true;
  await page.route(path, async (route) => {
    if (route.request().method() !== "POST" || !first) return route.continue();
    first = false;
  });
  return sent;
}

test("Stop sharing, then Back at once: the link is stopped", async ({ page }) => {
  const email = newEmail();
  try {
    const client = await signedIn(page, email);
    const made = await client.rpc("share_create", { p_first_name: null, p_include_routine: false, p_routine_item_ids: [], p_expiry_days: 7, p_consent_version: SHARE_CONSENT_VERSION });
    if (made.error) throw new Error(`share_create failed: ${made.error.message}`);

    // The page's own first request, the preview, is the slow one: Stop sharing waits behind it.
    const sent = await firstNeverAnswered(page, /\/app\/me\/share$/);
    await page.getByTestId("tab-me").click();
    await expect(page).toHaveURL(/\/app\/me$/);
    await page.getByTestId("me-share").click();
    await expect(page).toHaveURL(/\/app\/me\/share$/);
    await expect.poll(() => sent, { message: "the preview was asked for" }).toEqual(["/app/me/share"]);
    await page.getByTestId("share-stop").click();
    await page.getByTestId("share-stop-yes").click();
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/me$/);
    await expect.poll(() => sent, { message: "Stop sharing was sent from Me", timeout: 15_000 }).toEqual(["/app/me/share", "/app/me"]);

    const open = async () => {
      const { data, error } = await client.from("share_links").select("revoked_at");
      if (error) throw new Error(`reading the links failed: ${error.message}`);
      return data.map((link) => (link.revoked_at === null ? "open" : "stopped"));
    };
    await expect.poll(open, { message: "the link", timeout: 30_000 }).toEqual(["stopped"]);
  } finally {
    await cleanup(email);
  }
});

test("Delete an entry while something else on it is still saving, then Today at once: the entry is gone", async ({ page }) => {
  const email = newEmail();
  try {
    const client = await signedIn(page, email);
    const id = randomUUID();
    const saved = await client.rpc("save_entry", { p_id: id, p_date: "2026-10-01", p_body: "A walk by the river.", p_is_moment: false, p_expected_updated_at: null });
    if (saved.error) throw new Error(`save_entry failed: ${saved.error.message}`);

    // The star is the slow one here. Reflect would be the usual one, but it asks the AI.
    const sent = await firstNeverAnswered(page, /\/app\/entries\/[0-9a-f-]{36}(\?|$)/);
    await page.goto(`/app/entries/${id}?from=%2Fapp`);
    // Tapped until the page answers: before its code has run, a tap does nothing. While the save is out, another does neither.
    await expect(async () => {
      await page.getByTestId("entry-moment-toggle").click();
      expect(sent).toEqual([`/app/entries/${id}`]);
    }).toPass({ timeout: 15_000 });
    await page.getByTestId("entry-more").click();
    await page.getByTestId("entry-menu-delete").click();
    await page.getByTestId("entry-delete-confirm").click();
    await page.getByTestId("tab-today").click();
    await expect(page).toHaveURL(/\/app$/);
    await expect.poll(() => sent, { message: "Delete was sent from Today", timeout: 15_000 }).toEqual([`/app/entries/${id}`, "/app"]);

    const left = async () => {
      const { count, error } = await client.from("entries").select("id", { count: "exact", head: true });
      if (error) throw new Error(`counting the entries failed: ${error.message}`);
      return count;
    };
    await expect.poll(left, { message: "entries left", timeout: 30_000 }).toBe(0);
  } finally {
    await cleanup(email);
  }
});
