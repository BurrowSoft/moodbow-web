import { readFile } from "node:fs/promises";
import { expect, test, type Frame, type Page, type Request } from "@playwright/test";
import conditions from "../../content/conditions.json";
import countries from "../../content/contracts/countries.json";
import messages from "../../src/messages/en.json";
import fr from "../../src/messages/fr.json";
import { monthsBefore } from "../../src/lib/journal/onThisDay";
import { axeAtWidths } from "../axe";
import { POLICY_VERSIONS } from "../../src/lib/legalVersions";
import { aiConsent, reflectCode, seedEntry, journalToday, aiAvailable, cleanup, configured, confirmEmail, createConfirmedUser, exists, lastWeekMonday, seedCheckIns, newEmail, newPassword, notConfigured, profileLocale, profileSaver, revokeSessions, setProfileLocale, signedUpUnconfirmed, sweep, grantPlusTrial, plusOnStaging, picturesOnStaging, seedMoment, pictureFiles, seedTags, boOff, turnBoOffInOlderApp, grantAiConsent } from "./staging";

// The launch-critical journeys (1.0), end to end against staging with a
// throwaway account each: sign-up → confirm → consent → setup → check-in →
// entry → Timeline → Insights → export → delete account; and the AI-on
// path through Me → AI's consent sheet. Run by the CI "journeys" job (its own
// build, pointed at staging); skipped where the staging secrets aren't set.
test.skip(!configured, notConfigured);
test.describe.configure({ timeout: 90_000 });

test.beforeAll(async () => {
  await sweep();
});

const ENTRY = "A calm walk by the river after work, then tea with a friend.";

// Home's Start → Create account, with its one tick (1.4.4 A1; no AI box: AI is asked only in Me → AI) →
// confirmed → Today (1.3 §6).
// The real form sends a real email, and staging limits those: heavy days failed CI on "Please wait a
// minute". So the journeys that test the form are tagged @real-email and run on PRs that touch
// sign-up, and in the daily run of everything on master (ci.yml); the rest start from accountAtSetup, which sends none.
async function signUp(page: Page, email: string): Promise<string> {
  const password = newPassword();
  await page.goto("/");
  await page.getByTestId("home-start").click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByTestId("one-tick-legal")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  // One unticked box; Create account is always there, and without the tick it says so under the box.
  await expect(page.getByTestId("consent-health")).not.toBeChecked();
  for (const id of ["consent-privacy", "consent-age", "consent-ai"]) await expect(page.getByTestId(id)).toHaveCount(0);
  await page.getByTestId("signup-submit").click();
  await expect(page.getByTestId("one-tick-error")).toBeVisible();
  await expect(page.getByTestId("consent-health")).toBeFocused();
  await page.getByTestId("consent-health").check();
  await page.getByTestId("signup-submit").click();

  // Staging asks for confirmation: confirm through the admin API, then the
  // "I've confirmed" button signs in. (Without confirmation it goes straight on.)
  const checkEmail = page.getByTestId("check-email");
  await expect(checkEmail.or(page.getByTestId("checkin-card"))).toBeVisible({ timeout: 20_000 });
  if (await checkEmail.isVisible()) {
    await confirmEmail(email);
    await page.getByTestId("check-email-confirmed").click();
  }
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
  return password;
}

test.describe("launch journeys", () => {
  test("AI off: sign-up to delete account, through every tab and the export", { tag: "@real-email" }, async ({ page }) => {
    const email = newEmail();
    try {
      await signUp(page, email);

      // Setup after first use (1.3 §6): the journal opened at once; Setup is still there to open.
      await page.goto("/setup");
      // No AI, so no focus or tone; just the reminder.
      await expect(page.getByTestId("setup-tone-warm")).toHaveCount(0);
      await expect(page.getByTestId("setup-reminder-time")).toBeVisible();
      await page.getByTestId("setup-done").click();
      await expect(page).toHaveURL(/\/app$/);

      // Today: a check-in.
      await page.getByTestId("checkin-mood-4").click();
      await page.getByTestId("checkin-save").click();
      await expect(page.getByTestId("checkin-status")).toHaveText(messages.today.checkinSaved);
      await expect(page.getByTestId("checkin-summary-mood")).toContainText(messages.today.mood4);

      // An entry, then its view.
      await page.getByTestId("today-write").click();
      await expect(page).toHaveURL(/\/app\/write/);
      await page.getByTestId("entry-text").fill(ENTRY);
      await page.getByTestId("entry-save").click();
      await expect(page).toHaveURL(/\/app$/);
      await page.locator('[data-testid^="today-entry-"]').first().click();
      // Opened from Today: the link says so (audit B), so the nav keeps Today.
      await expect(page).toHaveURL(/\/app\/entries\/[0-9a-f-]{36}\?from=%2Fapp$/);
      await expect(page.getByTestId("entry-body")).toContainText(ENTRY);
      await expect(page.getByTestId("entry-checkin")).toBeVisible();

      // Timeline: today's day, its mood and the entry.
      await page.getByTestId("tab-timeline").click();
      await expect(page).toHaveURL(/\/app\/timeline$/);
      // The day header is a link; the entries are its siblings in the row's <li>.
      const day = page.locator("li").filter({ has: page.locator('[data-testid^="timeline-day-"]') }).first();
      await expect(day.getByTestId("timeline-mood-dot")).toBeVisible();
      await expect(day.locator('[data-testid^="timeline-entry-"]')).toHaveCount(1);

      // Insights: a free account sees the labelled example, never its own data (spec "Insights
      // become Plus", 14 Nov), with the way to Plus; the tab bar stays.
      await page.getByTestId("tab-insights").click();
      await expect(page).toHaveURL(/\/app\/insights$/);
      await expect(page.getByTestId("insights-example")).toBeVisible();
      await expect(page.getByTestId("insights-example-see")).toBeVisible();
      await expect(page.getByTestId("insights-not-enough-mood")).toHaveCount(0);

      // Me: the export, both files, each with the entry in it.
      await page.getByTestId("tab-me").click();
      await expect(page).toHaveURL(/\/app\/me$/);
      await page.getByTestId("me-export").click();
      await expect(page.getByTestId("me-export-status")).toBeVisible({ timeout: 20_000 });
      for (const [id, name] of [
        ["me-export-txt", /^moodbow-journal-\d{4}-\d{2}-\d{2}\.txt$/],
        ["me-export-json", /^moodbow-export-\d{4}-\d{2}-\d{2}\.json$/],
      ] as const) {
        const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId(id).click()]);
        expect(download.suggestedFilename()).toMatch(name);
        const text = await readFile((await download.path())!, "utf8");
        expect(text).toContain(ENTRY);
        if (id === "me-export-txt") expect(text.startsWith("Moodbow: your journal")).toBe(true);
        else expect(JSON.parse(text)).toMatchObject({ format: "moodbow-export", format_version: 1 });
      }

      // Delete the account: typed confirmation, signed out, and gone.
      await page.getByTestId("me-delete").click();
      const dialog = page.getByTestId("delete-dialog");
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId("delete-confirm")).toBeDisabled();
      await page.getByTestId("delete-confirm-input").fill("DELETE");
      await page.getByTestId("delete-confirm").click();
      await expect(page).toHaveURL(/\/sign-in\?signed_out=deleted$/, { timeout: 20_000 });
      await expect(page.getByTestId("signed-out-notice")).toBeVisible();
      expect(await exists(email)).toBe(false);
    } finally {
      await cleanup(email);
    }
  });

  test("an entry save that never answers: the generic error at the editor's 30 s wait, Save works again, the text is kept (#122 T2b)", async ({ page }) => {
    test.setTimeout(120_000);
    const email = newEmail();
    try {
      await accountAtSetup(page, email);
      await expect(page).toHaveURL(/\/app$/);
      await page.getByTestId("today-write").click();
      await expect(page).toHaveURL(/\/app\/write/);

      // Only the Save POST (a server action) is held; every other request goes through.
      const held: (() => Promise<void>)[] = [];
      await page.route(
        (url) => url.pathname.endsWith("/app/write"),
        async (route) => {
          const request = route.request();
          if (request.method() === "POST" && (await request.headerValue("next-action"))) held.push(() => route.abort());
          else await route.continue();
        },
      );
      await page.getByTestId("entry-text").fill(ENTRY);
      const sent = Date.now();
      await page.getByTestId("entry-save").click();
      await expect(page.getByTestId("entry-error")).toHaveText(messages.today.errGeneric, { timeout: 40_000 });
      expect(Date.now() - sent).toBeLessThan(40_000);
      expect(held.length).toBe(1);
      await expect(page.getByTestId("entry-save")).toBeEnabled();
      await expect(page.getByTestId("entry-text")).toHaveValue(ENTRY);
      await expect(page).toHaveURL(/\/app\/write/);
      for (const release of held) await release();
    } finally {
      await cleanup(email);
    }
  });

  // The AI consent is asked only in Me → AI (UX, 23 Nov, the AI go-live, as the app; the Reviewer's
  // conditions): nothing at sign-up; Not now records nothing; Turn on AI records one consent at this
  // build's version; Off records the withdrawal, and reflect itself then refuses (ai_consent_required).
  test("AI on: Me → AI's sheet, the consent at this build's version, Off withdraws it", { tag: "@real-email" }, async ({ page }) => {
    const email = newEmail();
    try {
      const password = await signUp(page, email);
      expect(await aiConsent(email, password), "nothing asked at sign-up").toEqual({ granted: false, version: null });

      // The sheet needs staging's global AI switch, which is off outside AI windows (decision 123):
      // read it as the app does, and skip rather than fail while it's off.
      test.skip(!(await aiAvailable(email, password)), "staging's AI switch is off (get_me().ai_available false): AI-on journey skipped");
      await page.goto("/app/me");
      const sheet = page.getByRole("dialog", { name: messages.ai.aiConfirmTitle });
      await page.getByTestId("me-ai-on").click();
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText(messages.ai.consentAiBody);
      await page.getByTestId("me-ai-sheet-not-now").click();
      await expect(sheet).toHaveCount(0);
      await expect(page.getByTestId("me-ai-on")).not.toBeChecked();
      expect(await aiConsent(email, password), "Not now records nothing").toEqual({ granted: false, version: null });

      await page.getByTestId("me-ai-on").click();
      await page.getByTestId("me-ai-sheet-turn-on").click();
      // The switch shows On at once (the page's optimistic state) while the action records the consent, so the
      // stored consent is polled, not read once (window 2, 23 Nov: a single read beat the save).
      await expect(page.getByTestId("me-ai-tone-warm")).toBeChecked();
      await expect
        .poll(() => aiConsent(email, password), { message: "Turn on AI: one consent at this build's version", timeout: 15_000 })
        .toEqual({ granted: true, version: POLICY_VERSIONS.ai });
      // The save may still be finishing (the setting after the consent), and input is ignored meanwhile: wait for it.
      await expect(page.getByTestId("me-ai-tone-direct")).not.toHaveAttribute("aria-disabled", "true");
      await page.getByTestId("me-ai-tone-direct").check();
      await expect(page.getByTestId("me-ai-tone-direct")).toBeChecked();

      // Off: the withdrawal, and the server's own gate refuses a reflection (before any model call).
      const entry = await seedEntry(email, password, await journalToday(email, password), ENTRY);
      await expect(page.getByTestId("me-ai-tone-direct")).not.toHaveAttribute("aria-disabled", "true");
      await page.getByTestId("me-ai-on").click();
      await expect(page.getByTestId("me-ai-off")).toBeVisible();
      await expect.poll(async () => (await aiConsent(email, password)).granted, { message: "Off records the withdrawal" }).toBe(false);
      expect(await reflectCode(email, password, entry)).toEqual({ status: 403, code: "ai_consent_required" });
    } finally {
      await cleanup(email);
    }
  });

  // Insights' Patterns | AI (decision 258), the Reviewer's musts: where AI isn't available there's no control and no
  // word of AI anywhere on /app/insights (text, labels, titles), and a kept "ai" or ?view=ai is Patterns. Runs whenever
  // staging's switch is off, i.e. on every run outside an AI window.
  test("AI not available: Insights has no Patterns | AI control and no word of AI, whatever's kept or asked", { tag: "@real-email" }, async ({ page }) => {
    const email = newEmail();
    try {
      const password = await signUp(page, email);
      test.skip(await aiAvailable(email, password), "staging's AI switch is on (an AI window): this checks it off");
      for (const [route, saved, words] of [
        ["", "en", /\b(AI|Anthropic)\b|reflection/i],
        ["/de", "de", /\b(KI|Anthropic)\b|reflexion/i],
        ["/fr", "fr", /\b(IA|Anthropic)\b|réflexion/i],
      ] as const) {
        await setProfileLocale(email, password, saved);
        await page.goto(`${route}/app/insights`);
        await expect(page.getByTestId("insights-example")).toBeVisible({ timeout: 15_000 });
        // A choice kept from a day with AI, and an address asking for AI.
        await page.evaluate(() => window.localStorage.setItem("mb:insights-view", "ai"));
        for (const path of [`${route}/app/insights`, `${route}/app/insights?view=ai`]) {
          await page.goto(path);
          await expect(page.getByTestId("insights-example")).toBeVisible({ timeout: 15_000 });
          await expect(page.getByRole("tablist")).toHaveCount(0);
          await expect(page.getByTestId("insights-ai-invite")).toHaveCount(0);
          await expect(page.getByTestId("insights-reflections")).toHaveCount(0);
          const shown = await page.evaluate(() =>
            [document.body.innerText, ...[...document.querySelectorAll("[aria-label], [title], [alt], [placeholder]")].flatMap((e) => ["aria-label", "title", "alt", "placeholder"].map((a) => e.getAttribute(a) ?? ""))].join("\n"),
          );
          expect(shown, `${path}: no word of AI`).not.toMatch(words);
        }
        // See all isn't there either: back to Insights.
        await page.goto(`${route}/app/insights/reflections`);
        await expect(page).toHaveURL(new RegExp(`${route}/app/insights$`));
      }
    } finally {
      await cleanup(email);
    }
  });

  // Insights → AI's invitation (decision 258, board 30b), in an AI window: its button only opens the one-time sheet;
  // Not now records nothing; Turn on AI records one consent at this build's version, and the AI segment is then Your
  // reflections (none yet) first, Your week (a free account: its Plus line), and AI settings. The choice is kept.
  test("Insights → AI: the invitation opens the sheet, Not now records nothing, Turn on AI shows the AI segment", { tag: "@real-email" }, async ({ page }) => {
    const email = newEmail();
    try {
      const password = await signUp(page, email);
      test.skip(!(await aiAvailable(email, password)), "staging's AI switch is off (get_me().ai_available false): AI-on journey skipped");
      await page.goto("/app/insights");
      await expect(page.getByTestId("insights-tab-patterns")).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
      await expect(page.getByTestId("insights-example")).toBeVisible();
      await page.getByTestId("insights-tab-ai").click();
      await expect(page.getByTestId("insights-tab-ai")).toHaveAttribute("aria-selected", "true");
      await expect(page).toHaveURL(/[?&]view=ai\b/);
      const invite = page.getByTestId("insights-ai-invite");
      await expect(invite).toBeVisible();
      await expect(page.getByTestId("insights-example")).toBeHidden();
      const sheet = page.getByRole("dialog", { name: messages.ai.aiConfirmTitle });
      await invite.getByTestId("insights-ai-invite-turn-on").click();
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText(messages.ai.consentAiBody);
      expect(await aiConsent(email, password), "the invitation's button records nothing").toEqual({ granted: false, version: null });
      await page.getByTestId("insights-ai-sheet-not-now").click();
      await expect(sheet).toHaveCount(0);
      expect(await aiConsent(email, password), "Not now records nothing").toEqual({ granted: false, version: null });

      await invite.getByTestId("insights-ai-invite-turn-on").click();
      await page.getByTestId("insights-ai-sheet-turn-on").click();
      await expect
        .poll(() => aiConsent(email, password), { message: "Turn on AI: one consent at this build's version", timeout: 15_000 })
        .toEqual({ granted: true, version: POLICY_VERSIONS.ai });
      const reflections = page.getByTestId("insights-reflections");
      await expect(reflections.getByTestId("insights-reflections-empty")).toHaveText(messages.ai.reflectionsEmpty, { timeout: 15_000 });
      await expect(page.getByTestId("weekly-report-plus")).toContainText(messages.ai.reportPlusLine);
      await expect(page.getByTestId("insights-ai-settings")).toHaveAttribute("href", /\/app\/me#me-ai$/);
      await expect(page.getByTestId("insights-ai-invite")).toHaveCount(0);
      // Kept on this device: Insights opens on AI again.
      await page.goto("/app/insights");
      await expect(page.getByTestId("insights-tab-ai")).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
      await expect(reflections).toBeVisible();
    } finally {
      await cleanup(email);
    }
  });
});

// Tonight's flows (UX & PM 2026-11-03), so they stay protected after merge.
// Each journey runs once its PR is on master: flip its entry here in the
// same follow-up that lands it (until then it's skipped, not failed).
const LANDED = {
  hiddenDraft: true, // #142: the draft is written when the page is hidden
  signOutChoice: true, // #147: Sign out asks Keep it / Delete it
  deleteAnnounce: true, // #145 + #146: "Entry deleted", focus on the h1
};

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
}

// An account at Setup, without the form's email: confirmed, signed in through the page.
// The card's first link, whole on its first screen, above the fade, at 320x640 at 300 %. The cases that
// don't fit, one by one (UX, #255), as the most px each may run under the fade. Colombia has no helpline,
// so its first link is the emergency number, and the sentence above it already says to call one.
const FIRST_LINK_OVER: Record<string, number> = { "CO /pt-br": 1, "VN /pt-br": 1 };
const firstLinkOnScreen = (card: Element) => {
  const fade = card.querySelector("[data-testid=dialog-more]");
  const shown = Math.min(innerHeight, (fade ?? card).getBoundingClientRect()[fade ? "top" : "bottom"]);
  const link = card.querySelector("a")!;
  const top = link.getClientRects()[0];
  return { over: Math.round(link.getBoundingClientRect().bottom - shown), tappable: top.top < shown && link.contains(document.elementFromPoint(top.left + 4, top.top + top.height / 2)) };
};

async function accountAtSetup(page: Page, email: string): Promise<string> {
  const password = newPassword();
  await signedUpUnconfirmed(email, password);
  await confirmEmail(email);
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
  return password;
}

// The draft keys this browser holds (mb:draft-entry:<uid>:…).
const draftKeys = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith("mb:draft-entry:")));

// From the editor to Me with unsaved text: the leave dialog, Keep draft.
async function keepDraftAndGoToMe(page: Page): Promise<void> {
  await page.getByTestId("tab-me").click();
  await page.getByTestId("entry-keep-draft").click();
  await expect(page).toHaveURL(/\/app\/me$/);
}

test.describe("tonight's flows", () => {
  test("a phone hiding the tab: the text not yet autosaved survives the tab being closed (#142)", async ({ page, context }) => {
    test.skip(!LANDED.hiddenDraft, "#142 isn't on master yet");
    const email = newEmail();
    try {
      await accountAtSetup(page, email);
      await expect(page).toHaveURL(/\/app$/);
      await page.getByTestId("today-write").click();
      await expect(page).toHaveURL(/\/app\/write/);
      await page.getByTestId("entry-text").fill(ENTRY);
      // Hidden at once (well inside the 2 s autosave), the way a phone
      // backgrounds a tab, then closed without beforeunload (Playwright's
      // close doesn't run it), as the system closing it later would.
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.close();
      const again = await context.newPage();
      await again.goto("/app/write");
      await expect(again.getByTestId("entry-text")).toHaveValue(ENTRY);
    } finally {
      await cleanup(email);
    }
  });

  test("sign out with unsaved writing: Keep it brings it back after signing in; Delete it leaves nothing (#147)", async ({ page }) => {
    test.skip(!LANDED.signOutChoice, "#147 isn't on master yet");
    const email = newEmail();
    try {
      const password = await accountAtSetup(page, email);
      await expect(page).toHaveURL(/\/app$/);

      // Keep it.
      await page.getByTestId("today-write").click();
      await page.getByTestId("entry-text").fill(ENTRY);
      await keepDraftAndGoToMe(page);
      await page.getByTestId("me-sign-out").click();
      await expect(page.getByTestId("sign-out-dialog")).toBeVisible();
      await expect(page.getByTestId("sign-out-keep")).toBeFocused();
      await page.getByTestId("sign-out-keep").click();
      await expect(page).toHaveURL(/\/sign-in/, { timeout: 20_000 });
      expect(await draftKeys(page)).toHaveLength(1);
      await signIn(page, email, password);
      await page.goto("/app/write");
      await expect(page.getByTestId("entry-text")).toHaveValue(ENTRY);

      // Delete it.
      await page.getByTestId("entry-text").fill("Not for the next person.");
      await keepDraftAndGoToMe(page);
      await page.getByTestId("me-sign-out").click();
      await page.getByTestId("sign-out-delete").click();
      await expect(page).toHaveURL(/\/sign-in/, { timeout: 20_000 });
      expect(await draftKeys(page)).toHaveLength(0);
      await signIn(page, email, password);
      await page.goto("/app/write");
      await expect(page.getByTestId("entry-text")).toHaveValue("");
    } finally {
      await cleanup(email);
    }
  });

  test("delete an entry: 'Entry deleted' is said, and focus is on the destination's title (#145, #146)", async ({ page }) => {
    test.skip(!LANDED.deleteAnnounce, "#145 and #146 aren't on master yet");
    const email = newEmail();
    try {
      await accountAtSetup(page, email);
      await expect(page).toHaveURL(/\/app$/);
      await page.getByTestId("today-write").click();
      await page.getByTestId("entry-text").fill(ENTRY);
      await page.getByTestId("entry-save").click();
      await expect(page).toHaveURL(/\/app$/);
      await page.locator('[data-testid^="today-entry-"]').first().click();
      // Opened from Today: the link says so (audit B), so the nav keeps Today.
      await expect(page).toHaveURL(/\/app\/entries\/[0-9a-f-]{36}\?from=%2Fapp$/);
      await page.getByTestId("entry-more").click();
      await page.getByTestId("entry-menu-delete").click();
      await page.getByTestId("entry-delete-confirm").click();
      // Back on Today, where it was opened from (decision 152).
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      // Said within the region's 5 s, before it clears.
      await expect(page.getByTestId("app-announce")).toHaveText(messages.entry.entryDeletedAnnounce);
      await expect(page.locator("#main h1")).toBeFocused();
      await expect(page.locator('[data-testid^="today-entry-"]')).toHaveCount(0);
    } finally {
      await cleanup(email);
    }
  });
});

// Every way into a first run, on to Today by client navigation alone. The
// journeys above go from Sign-up straight to Setup, so the browser never saw
// /app send a not-yet-onboarded person away; these do. Today's content is the
// assertion: the address and title were already right on the blank page.
test.describe("a first run reaches Today without a reload", () => {
  const finishSetup = async (page: Page) => {
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("tab-today")).toBeVisible();
  };

  // The real email link: it only keeps a web session once the journal is live.
  for (const how of ["countdown", "Continue"] as const) {
    test(`the email link, then ${how}: Setup, then Today`, async ({ page }) => {
      test.skip(!conditions["web-journal-live"].met, "the confirm link keeps a session only with web-journal-live met");
      const email = newEmail();
      const password = newPassword();
      try {
        await page.goto(`/auth/confirm?token_hash=${await signedUpUnconfirmed(email, password)}&type=signup`);
        await page.locator("main form button[type=submit]").click();
        await expect(page.getByTestId("email-confirmed-continue")).toBeVisible({ timeout: 20_000 });
        if (how === "Continue") await page.getByTestId("email-confirmed-continue").click();
        await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
        await finishSetup(page);
      } finally {
        await cleanup(email);
      }
    });
  }

  test("the email link on an account that still owes Consent: Consent, then Today", async ({ page }) => {
    test.skip(!conditions["web-journal-live"].met, "the confirm link keeps a session only with web-journal-live met");
    const email = newEmail();
    const password = newPassword();
    try {
      await page.goto(`/auth/confirm?token_hash=${await signedUpUnconfirmed(email, password, { consents: false })}&type=signup`);
      await page.locator("main form button[type=submit]").click();
      await expect(page.getByTestId("email-confirmed-continue")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("email-confirmed-continue").click();
      await expect(page).toHaveURL(/\/consent$/, { timeout: 20_000 });
      await page.getByTestId("consent-health").check();
      await page.getByTestId("consent-continue").click();
      await finishSetup(page);
    } finally {
      await cleanup(email);
    }
  });

  test("Setup after first use: the journal opens at once, the reminder off until chosen, Setup offered after a check-in", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      for (const path of ["/app/timeline", "/app/me"]) {
        await page.goto(path);
        await expect(page).toHaveURL(RegExp(`${path}$`));
      }
      // The protective default: the reminder is off until they choose one.
      await expect(page.getByTestId("me-reminder-on")).toHaveAttribute("aria-checked", "false");
      // Today offers Setup once there's a check-in.
      await page.goto("/app");
      await expect(page.getByTestId("today-setup-later")).toHaveCount(0);
      await page.getByTestId("checkin-mood-4").click();
      await page.getByTestId("checkin-save").click();
      await expect(page.getByTestId("checkin-summary")).toBeVisible({ timeout: 15_000 });
      await page.reload();
      await expect(page.getByTestId("today-setup-later")).toBeVisible();
      await page.getByTestId("today-setup-later-open").click();
      await expect(page).toHaveURL(/\/setup$/);
      await expect(page.getByTestId("setup-done")).toBeVisible();
    } finally {
      await cleanup(email);
    }
  });

  test("signing in before finishing Setup: Setup, then Today", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await finishSetup(page);
    } finally {
      await cleanup(email);
    }
  });

  test("a session revoked mid-visit: the next tab goes to sign-in, and signing in reaches Today", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await finishSetup(page);
      await page.getByTestId("tab-me").click();
      await expect(page).toHaveURL(/\/app\/me$/);
      await revokeSessions(email, password);
      await page.getByTestId("tab-today").click();
      // Two safe ends, whichever check sees the revoke first (#299's trace, UX 14 Nov): sign-in, or
      // the journal page's own "Your session has ended" (SessionEnded) with its Sign in. 5 of 7
      // runs went to sign-in; one showed the screen at /app. Either way, nothing of the journal.
      const ended = page.getByTestId("session-ended");
      await expect(page.getByLabel("Email").or(ended)).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("checkin-card")).toHaveCount(0);
      await expect(page.getByTestId("today-greeting")).toHaveCount(0);
      await expect(page.locator('[data-testid^="today-entry-"]')).toHaveCount(0);
      if (await ended.isVisible()) {
        await expect(ended).toContainText(messages.auth.sessionEndedTitle);
        await page.getByTestId("session-ended-sign-in").click();
      }
      await expect(page).toHaveURL(/\/sign-in/, { timeout: 20_000 });
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    } finally {
      await cleanup(email);
    }
  });

  test("no session on the next tab: says so, and signing in reaches Today", async ({ page, context }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await finishSetup(page);
      await page.getByTestId("tab-me").click();
      await expect(page).toHaveURL(/\/app\/me$/);
      await context.clearCookies();
      await page.getByTestId("tab-today").click();
      await expect(page.getByTestId("session-ended")).toContainText(messages.auth.sessionEndedTitle, { timeout: 20_000 });
      await expect(page.getByTestId("journal-unavailable")).toHaveCount(0);
      await page.getByTestId("session-ended-sign-in").click();
      await expect(page).toHaveURL(/\/sign-in/, { timeout: 20_000 });
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    } finally {
      await cleanup(email);
    }
  });

  test("an account with no consents yet: sign-in, Consent, Setup, then Today", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await createConfirmedUser(email, password);
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/consent$/, { timeout: 20_000 });
      // The one tick, "continue": one box, and the line under Continue.
      await expect(page.getByTestId("one-tick-legal")).toContainText("By continuing, you confirm you're 18 or older");
      await expect(page.getByTestId("consent-age")).toHaveCount(0);
      await page.getByTestId("consent-health").check();
      await page.getByTestId("consent-continue").click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await finishSetup(page);
    } finally {
      await cleanup(email);
    }
  });
});

// Stopped partway, the screen says to import the same file again. A browser
// fires no change for the file an input already holds, so the input has to let
// go of it, or nothing happens (Web Tester, #178).
test.describe("importing the same file again", () => {
  const signedIn = async (page: Page, email: string, password: string) => {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("tab-me").click();
    await expect(page).toHaveURL(/\/app\/me$/);
  };
  // 150 days: two batches of check-ins.
  const days = Array.from({ length: 150 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
  const file = { name: "export.csv", mimeType: "text/csv", buffer: Buffer.from(`date,mood\n${days.map((d) => `${d},4`).join("\n")}\n`) };
  const held = (page: Page) => page.getByTestId("import-file").evaluate((el) => (el as HTMLInputElement).files?.length ?? -1);

  test("stopped partway: the same file can be chosen again, without a reload, and finishes", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedIn(page, email, password);
      // The counts and the first batch go through; the second doesn't.
      let posts = 0;
      await page.route("**/app/me", async (route) => {
        if (route.request().method() === "POST" && ++posts > 2) await route.abort();
        else await route.continue();
      });
      await page.getByTestId("import-file").setInputFiles(file);
      await page.getByTestId("import-confirm").click();
      await expect(page.getByTestId("import-failed")).toContainText(messages.me.importStopped, { timeout: 60_000 });
      await page.unroute("**/app/me");

      // What makes a browser fire for the same file again.
      expect(await held(page)).toBe(0);
      await page.getByTestId("import-file").setInputFiles(file);
      await page.getByTestId("import-confirm").click();
      await expect(page.getByTestId("import-done")).toBeVisible({ timeout: 90_000 });
      expect(await held(page)).toBe(0);
    } finally {
      await cleanup(email);
    }
  });

  // Round 3 (the Web Tester's L6 T4): the mood-mapping select grew to its longest option and pushed
  // the page sideways at 320 px with text at 200 % (German, scrollWidth 362). Now it shrinks within its row.
  test("the mood mapping fits a 320 px screen with text at 200 %: no sideways scroll", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    const cdp = await page.context().newCDPSession(page);
    try {
      await signedIn(page, email, password);
      await page.setViewportSize({ width: 320, height: 800 });
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
      const daylio = ["full_date,date,weekday,time,mood,activities,note_title,note", "2026-10-10,x,x,9:00 am,sleepy,,,", "2026-10-11,x,x,9:00 am,a very long custom mood name,,,"].join("\n");
      await page.getByTestId("import-file").setInputFiles({ name: "daylio.csv", mimeType: "text/csv", buffer: Buffer.from(daylio) });
      await expect(page.getByTestId("import-moods")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page's sideways overflow").toBeLessThanOrEqual(0);
      for (const select of await page.locator("[data-testid^=import-mood-]").all()) {
        const box = (await select.boundingBox())!;
        expect(box.x + box.width, "a mapping select inside the screen").toBeLessThanOrEqual(320);
      }
      await page.getByTestId("import-cancel").click();
    } finally {
      await cleanup(email);
    }
  });

  test("a file it couldn't read, and Cancel: the same file can be chosen again", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedIn(page, email, password);
      await page.getByTestId("import-file").setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from("not,a,journal\n") });
      await expect(page.getByTestId("import-error")).toBeVisible();
      expect(await held(page)).toBe(0);
      await page.getByTestId("import-file").setInputFiles(file);
      await expect(page.getByTestId("import-confirm")).toBeVisible();
      await page.getByTestId("import-cancel").click();
      expect(await held(page)).toBe(0);
    } finally {
      await cleanup(email);
    }
  });
});

// Your week is on Today for everyone, free accounts included (Vitor, 14 Nov, #316); Insights shows
// a free account the example instead.
test.describe("Your week on Today", () => {
  test("a free account: under 4 check-ins no card; a pattern and how it looked; a hard week, only that and the way to help", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.locator("main form button[type=submit]").first().click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
      const monday = await lastWeekMonday(email);

      // Three check-ins: nothing, not even a message about too few days.
      await seedCheckIns(email, password, monday, [0, 1, 2].map((offset) => ({ offset, mood: 5 })));
      await page.goto("/app");
      await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("your-week")).toHaveCount(0);

      // A pattern (sleep), then how it looked, with the quiet line.
      await seedCheckIns(email, password, monday, [
        { offset: 0, mood: 5, sleep_hours: 8 },
        { offset: 1, mood: 5, sleep_hours: 8 },
        { offset: 2, mood: 4, sleep_hours: 7 },
        { offset: 3, mood: 2, sleep_hours: 5 },
        { offset: 4, mood: 3, sleep_hours: 6 },
      ]);
      await page.reload();
      const card = page.getByTestId("your-week");
      await expect(card.getByTestId("your-week-patternSleep")).toHaveText(messages.insights.yourWeekPatternSleep);
      await expect(card.getByTestId("your-week-lookMoreGood")).toHaveText(messages.insights.yourWeekLookMoreGood);
      await expect(card.getByTestId("your-week-caption")).toHaveText(messages.insights.yourWeekCaption);

      // A hard week: only that, and the help opens the card.
      await seedCheckIns(email, password, monday, [
        { offset: 0, mood: 1, sleep_hours: 8 },
        { offset: 1, mood: 2, sleep_hours: 8 },
        { offset: 2, mood: 1, sleep_hours: 5 },
        { offset: 3, mood: 2, sleep_hours: 5 },
        { offset: 4, mood: 4, sleep_hours: 6 },
      ]);
      await page.reload();
      await expect(card.getByTestId("your-week-hard")).toHaveText(messages.insights.yourWeekHard);
      await expect(card.locator('[data-testid^="your-week-pattern"], [data-testid^="your-week-look"], [data-testid="your-week-caption"], [data-testid="your-week-moment"]')).toHaveCount(0);
      await card.getByTestId("your-week-help").click();
      await expect(page.getByTestId("safety-card")).toBeVisible();
      // On Insights, this free account sees the example, and no Your week there.
      await page.goto("/app/insights");
      await expect(page.getByTestId("insights-example")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("your-week")).toHaveCount(0);
    } finally {
      await cleanup(email);
    }
  });
});

test("the Consumer Health Data link is in the footer inside the journal too", async ({ page }) => {
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await page.goto("/setup");
    const link = page.getByRole("contentinfo").locator('a[href$="/consumer-health-data"]');
    await expect(link, "Setup").toBeVisible();
    await page.getByTestId("setup-done").click();
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await expect(link, "Today").toBeVisible();
    await page.goto("/app/write");
    await expect(link, "writing").toBeVisible();
    await page.goto("/app/me");
    await expect(link, "Me").toBeVisible();
  } finally {
    await cleanup(email);
  }
});

// Inside the journal the saved language wins, if it's offered (row RT4). Each
// one asserts Today's content and that the page has stopped moving: an address
// alone was right on the blank page (#173).
test.describe("the saved language in the journal", () => {
  test.skip(!conditions["fr-offered-live"].met, "needs French offered");

  // Vitor's French sign-up on www (2026-11-06): the mail was French, the pages
  // after it English. The first page has no session, so only the link's own
  // language can set it; from the next page on, the saved language does.
  for (const [how, route] of [["a link with its language", "/fr"], ["a link without one, already sent", ""]]) {
    test(`French sign-up from ${how}: French through to Today`, async ({ page }) => {
      const email = newEmail();
      const password = newPassword();
      const french = () => expect(page.locator("html")).toHaveAttribute("lang", "fr");
      try {
        await page.goto(`${route}/auth/confirm?token_hash=${await signedUpUnconfirmed(email, password, { locale: "fr" })}&type=signup`);
        if (route) {
          await french();
          await expect(page.getByRole("heading", { level: 1 })).toHaveText(fr.confirmLink.signupTitle);
        }
        await page.locator("main form button[type=submit]").click();
        await expect(page).toHaveURL(/\/fr\/email-confirmed/, { timeout: 20_000 });
        await french();
        await expect(page.getByTestId("email-confirmed-continue")).toHaveText(fr.emailConfirmed.emailConfirmedContinue, { timeout: 20_000 });
        await page.getByTestId("email-confirmed-continue").click();
        await expect(page).toHaveURL(/\/fr\/app$/, { timeout: 20_000 });
        await french();
        await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
      } finally {
        await cleanup(email);
      }
    });
  }

  test("signed out, the language switcher is still there on the way in", async ({ page }) => {
    await page.goto("/fr/consent");
    await expect(page.locator("[data-language-switcher]")).toBeVisible();
    await page.goto("/fr/sign-in");
    await expect(page.locator("[data-language-switcher]")).toBeVisible();
  });

  test("signed in on /setup in another language: their saved one", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password, { locale: "fr" });
      await confirmEmail(email);
      await page.goto("/fr/sign-in");
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.locator("main form button[type=submit]").first().click();
      await expect(page).toHaveURL(/\/fr\/app$/, { timeout: 20_000 });
      // Signed in, Me → Language is the one control: no switcher to bounce off.
      await expect(page.locator("[data-language-switcher]")).toBeHidden();
      // The English route for real: the proxy would answer the French cookie itself.
      await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: page.url() }]);
      await page.goto("/setup");
      await expect(page).toHaveURL(/\/fr\/setup$/, { timeout: 20_000 });
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(fr.onboarding.setupTitle);
    } finally {
      await cleanup(email);
    }
  });

  // The labels are in the page's language, so by field, not by name.
  const signInForm = async (page: Page, email: string, password: string) => {
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
  };
  // Settled here: the address holds for two seconds, with no page load in that time.
  const settled = async (page: Page, path: string, lang: string | RegExp) => {
    // The whole path: "/app/me" must not match /pt-br/app/me, still on its way.
    const url = new RegExp(`^https?://[^/]+${path}$`);
    await expect(page).toHaveURL(url, { timeout: 20_000 });
    // A move: a new page load, or any other address (a soft bounce). The
    // router's own history update on this address isn't one.
    const moves: string[] = [];
    const load = (request: Request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) moves.push(request.url());
    };
    const elsewhere = (frame: Frame) => {
      if (frame === page.mainFrame() && !url.test(frame.url())) moves.push(frame.url());
    };
    page.on("request", load);
    page.on("framenavigated", elsewhere);
    await page.waitForTimeout(2_000);
    page.off("request", load);
    page.off("framenavigated", elsewhere);
    expect(moves, "the page kept moving").toEqual([]);
    await expect(page).toHaveURL(url);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
  };
  const today = (page: Page) => expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });

  test("English saved, a French browser: Today in English, and it stays there", async ({ browser }) => {
    const context = await browser.newContext({ locale: "fr-FR" });
    const page = await context.newPage();
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await expect(page).toHaveURL(/\/fr\/sign-in/);
      await signInForm(page, email, password);
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await today(page);
      await settled(page, "/app", "en");
      await today(page);
      await page.reload();
      await settled(page, "/app", "en");
      await today(page);
    } finally {
      await cleanup(email);
      await context.close();
    }
  });

  // German, once offered (de-offered-live): the same rule. No switch unasked; the saved language wins.
  test("English saved, a German browser: Today in English, and it stays there", async ({ browser }) => {
    const context = await browser.newContext({ locale: "de-DE" });
    const page = await context.newPage();
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await expect(page).toHaveURL(/\/de\/sign-in/);
      await signInForm(page, email, password);
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await today(page);
      await settled(page, "/app", "en");
      await today(page);
      await page.reload();
      await settled(page, "/app", "en");
      await today(page);
    } finally {
      await cleanup(email);
      await context.close();
    }
  });

  test("French saved, an English browser: Today in French; a tab keeps it", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password, { locale: "fr" });
      await confirmEmail(email);
      await page.goto("/sign-in");
      await signInForm(page, email, password);
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await today(page);
      await settled(page, "/fr/app", "fr");
      await page.getByTestId("tab-me").click();
      await settled(page, "/fr/app/me", "fr");
      await page.getByTestId("tab-today").click();
      await settled(page, "/fr/app", "fr");
      await today(page);
    } finally {
      await cleanup(email);
    }
  });

  test("the language cookie can't be written: the page in this language, with help and a notice, and no reload forever", async ({ browser }) => {
    const context = await browser.newContext({ locale: "fr-FR" });
    const page = await context.newPage();
    // As a privacy extension does: this one cookie never sticks.
    await page.addInitScript(() => {
      const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
      Object.defineProperty(document, "cookie", {
        get: () => cookie.get!.call(document),
        set: (value: string) => {
          if (!value.startsWith("NEXT_LOCALE=")) cookie.set!.call(document, value);
        },
      });
    });
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await signInForm(page, email, password);
      // Today follows the saved language too (Setup comes after first use). The move can't stick, so after one try
      // it settles here, never on a bare link (#401, UX 20 Nov): Today in this address's language, usable, Get help
      // there, and a notice in theirs offering it.
      const notice = page.getByTestId("saved-language-notice");
      await expect(notice).toBeVisible({ timeout: 20_000 });
      await settled(page, "/fr/app", "fr");
      await expect(page.getByTestId("checkin-card")).toBeVisible();
      await expect(page.getByTestId("today-help")).toBeVisible();
      await expect(notice).toHaveAttribute("role", "status");
      await expect(notice.locator("p")).toHaveAttribute("lang", "en");
      await expect(notice).toContainText("Your journal is set to English.");
      // The notice's link gets them there: the server sets the cookie on that load.
      await page.getByTestId("saved-language-switch").click();
      await settled(page, "/app", "en");
      await today(page);
      await expect(page.getByTestId("saved-language-notice")).toHaveCount(0);
    } finally {
      await cleanup(email);
      await context.close();
    }
  });

  test("a saved language that isn't offered keeps the route", async ({ page }) => {
    test.skip(conditions["it-offered-live"].met, "needs Italian not offered");
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password, { locale: "it" });
      await confirmEmail(email);
      await page.goto("/sign-in");
      await signInForm(page, email, password);
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await today(page);
      await settled(page, "/app", "en");
    } finally {
      await cleanup(email);
    }
  });

  test("Me → Language, there and back: content each time, no bounce; the switcher only outside the journal", async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await signInForm(page, email, password);
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await today(page);
      await expect(page.locator("footer nav [lang]")).toHaveCount(0);
      await page.getByTestId("tab-me").click();
      await expect(page).toHaveURL(/\/app\/me$/);

      await page.getByTestId("me-language").selectOption("fr");
      await settled(page, "/fr/app/me", "fr");
      await expect(page.getByTestId("me-language")).toHaveValue("fr");
      expect(await profileLocale(email)).toBe("fr");
      await page.getByTestId("tab-today").click();
      await settled(page, "/fr/app", "fr");
      await today(page);

      await page.getByTestId("tab-me").click();
      await expect(page).toHaveURL(/\/fr\/app\/me$/);
      await page.getByTestId("me-language").selectOption("pt-br");
      await settled(page, "/pt-br/app/me", /^pt/i);
      await expect(page.getByTestId("me-language")).toHaveValue("pt-br");
      expect(await profileLocale(email)).toBe("pt");

      await page.getByTestId("me-language").selectOption("en");
      await settled(page, "/app/me", "en");
      await expect(page.getByTestId("me-language")).toHaveValue("en");
      expect(await profileLocale(email)).toBe("en");
      await page.reload();
      await settled(page, "/app/me", "en");
      await page.getByTestId("tab-today").click();
      await settled(page, "/app", "en");
      await today(page);

      await page.goto("/help");
      await expect(page.locator("footer nav [lang]").first()).toBeVisible();
    } finally {
      await cleanup(email);
    }
  });

  test("a first sign-up on /pt-br: saved as pt, Today in Portuguese, no bounce", { tag: "@real-email" }, async ({ page }) => {
    const email = newEmail();
    const password = newPassword();
    try {
      await page.goto("/pt-br");
      await page.getByTestId("home-start").click();
      await expect(page).toHaveURL(/\/pt-br\/sign-up$/);
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.getByTestId("consent-health").check();
      await page.getByTestId("signup-submit").click();
      await expect(page.getByTestId("check-email")).toBeVisible({ timeout: 20_000 });
      await confirmEmail(email);
      await page.getByTestId("check-email-confirmed").click();
      await expect(page).toHaveURL(/\/pt-br\/app$/, { timeout: 20_000 });
      expect(await profileLocale(email)).toBe("pt");
      await today(page);
      await settled(page, "/pt-br/app", /^pt/i);
      await page.reload();
      await settled(page, "/pt-br/app", /^pt/i);
      await today(page);
    } finally {
      await cleanup(email);
    }
  });
});

// The longest words we have, at the narrowest phones: whole words in the tab
// bar, in every language, with nothing scrolling sideways (Web Tester, #178).
test.describe("the tab bar in every language", () => {
  for (const width of [320, 390]) {
    test(`${width} px: no label breaks inside a word`, async ({ page }) => {
      // 9 languages since vi and id (about 20 s for 7 on CI): past the 30 s default.
      test.setTimeout(90_000);
      const email = newEmail();
      const password = newPassword();
      try {
        await signedUpUnconfirmed(email, password);
        await confirmEmail(email);
        await page.goto("/sign-in");
        await page.getByLabel("Email").fill(email);
        await page.getByLabel("Password").fill(password);
        await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
        await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
        await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
        await page.setViewportSize({ width, height: 800 });
        for (const [route, saved] of [["", "en"], ["/th", "th"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/it", "it"], ["/vi", "vi"], ["/id", "id"]]) {
          await setProfileLocale(email, password, saved);
          await page.goto(`${route}/app`);
          await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
          // A label's lines: one per word at most; a broken word adds one.
          const labels = await page.locator('a[data-testid^="tab-"] [data-tab-label]').evaluateAll((spans) =>
            spans.filter((span) => getComputedStyle(span).display !== "none").map((span) => {
              const range = document.createRange();
              range.selectNodeContents(span);
              const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
              return { text: span.textContent ?? "", lines: tops.size };
            }),
          );
          expect(labels, route).toHaveLength(4);
          for (const { text, lines } of labels) expect(lines, `${route || "/en"}: ${text}`).toBeLessThanOrEqual(text.trim().split(/\s+/).length);
          expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(width);
          // Text at its normal size keeps its words: icons only is for large text.
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
          await expect(page.locator("ul[data-tab-icons]"), `${route || "/en"} at 100%`).toHaveCount(0);
          // Browser text at 200% and 300%: one line each, scaled to share the row
          // and never under 11 px; or icons only, each tab still named.
          for (const percent of [200, 300]) {
            await page.addStyleTag({ content: `html { font-size: ${percent}% }` });
            await expect
              .poll(
                () =>
                  page.locator('a[data-testid^="tab-"]').evaluateAll((links) =>
                    links.flatMap((link) => {
                      const label = link.querySelector("[data-tab-label]");
                      if (!label || !label.textContent?.trim()) return ["a tab with no name"];
                      const style = getComputedStyle(label);
                      if (style.position === "absolute") return [];
                      const range = document.createRange();
                      range.selectNodeContents(label);
                      const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
                      const size = parseFloat(style.fontSize);
                      return lines === 1 && size >= 11 && link.scrollWidth <= link.clientWidth ? [] : [`${label.textContent}: ${lines} lines, ${size} px, ${link.scrollWidth} in ${link.clientWidth}`];
                    }),
                  ),
                { message: `${route || "/en"} at ${percent}%` },
              )
              .toEqual([]);
          }
        }
      } finally {
        await cleanup(email);
      }
    });
  }

  // The browser's real text setting: rem-based breakpoints move with it, which an
  // injected style doesn't do, and that hid both of these (Web Tester, #193).
  test("large text, set in the browser: tabs keep their words on a wider phone; nothing scrolls sideways", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
    test.setTimeout(180_000);
    const email = newEmail();
    const password = newPassword();
    const cdp = await page.context().newCDPSession(page);
    const textAt = (percent: number) => cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
    try {
      await signedUpUnconfirmed(email, password);
      await confirmEmail(email);
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: messages.auth.signinSubmit }).click();
      await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
      await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });

      const labelSize = async () => {
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        return page.evaluate(() => (document.querySelector("ul[data-tab-icons]") ? "icons" : parseFloat(getComputedStyle(document.querySelector("[data-tab-label]")!).fontSize)));
      };
      await textAt(200);
      for (const [route, saved] of [["", "en"], ["/th", "th"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/it", "it"], ["/vi", "vi"], ["/id", "id"]]) {
        await setProfileLocale(email, password, saved);
        await page.setViewportSize({ width: 320, height: 800 });
        await page.goto(`${route}/app`);
        await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), route || "/en").toBe("32px");
        await expect.poll(labelSize, { message: `${route || "/en"} at 320` }).toBeGreaterThanOrEqual(11);
        const narrow = (await labelSize()) as number;
        await page.setViewportSize({ width: 390, height: 800 });
        await expect.poll(labelSize, { message: `${route || "/en"} at 390` }).toBeGreaterThanOrEqual(narrow);
      }

      await setProfileLocale(email, password, "en");
      await page.setViewportSize({ width: 320, height: 800 });

      // The safety card at the largest text: Close is a button to tap, not a
      // column of letters, and it closes.
      await textAt(300);
      await page.setViewportSize({ width: 320, height: 640 });
      for (const [route, saved] of [["", "en"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/th", "th"], ["/vi", "vi"], ["/id", "id"]]) {
        await setProfileLocale(email, password, saved);
        await page.goto(`${route}/app/me`);
        await page.getByTestId("me-get-help").click();
        // Taller than the window: it opens at its top, with a fade showing there's
        // more, and the first help line is on the first screen (firstLinkOnScreen has the known limit).
        const card = page.getByTestId("safety-card");
        await expect(card.getByRole("heading", { level: 2 })).toBeInViewport();
        await expect(card.getByTestId("dialog-more")).toBeVisible();
        expect(await card.evaluate((el) => el.scrollTop), "opens at its top").toBe(0);
        const first = await card.evaluate(firstLinkOnScreen);
        expect.soft(first.tappable, `the first help line can be tapped on the first screen, ${route || "/en"}`).toBe(true);
        expect.soft(first.over, `px of the first help line past the first screen, ${route || "/en"}`).toBeLessThanOrEqual(0);
        // "Find a helpline" stays under the help's cap, not three times its size.
        const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
        expect(await card.getByTestId("safety-find-helpline").evaluate(size), `the helpline link's size, ${route || "/en"}`).toBeLessThan(await page.getByTestId("safety-close").evaluate(size));
        const close = page.getByTestId("safety-close");
        await close.scrollIntoViewIfNeeded();
        await expect(close, route || "/en").toBeInViewport();
        const lines = await close.evaluate((button) => {
          const range = document.createRange();
          range.selectNodeContents(button);
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        });
        expect(lines, `Close's lines, ${route || "/en"}`).toBe(1);
        await close.click();
        await expect(page.getByTestId("safety-card"), route || "/en").toHaveCount(0);
      }
      await setProfileLocale(email, password, "en");
      await page.setViewportSize({ width: 320, height: 800 });

      // The delete dialog: its title and warning first, not scrolled down to a button.
      await page.goto("/app/me");
      await page.getByTestId("me-delete").click();
      const deleting = page.getByTestId("delete-dialog");
      await expect(deleting.getByRole("heading", { level: 2 })).toBeInViewport();
      expect(await deleting.evaluate((el) => el.scrollTop), "the delete dialog opens at its top").toBe(0);
      await page.keyboard.press("Escape");
      await expect(deleting).toHaveCount(0);

      // Today's check-in once a mood is picked, where its details open.
      await textAt(200);
      await page.goto("/app");
      await page.getByTestId("checkin-mood-3").click();
      await expect(page.getByTestId("checkin-sleep-quality-good")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "Today's details at 200%").toBeLessThanOrEqual(0);

      for (const percent of [200, 300]) {
        await textAt(percent);
        for (const path of ["/app", "/app/timeline", "/app/insights", "/app/me", "/app/write"]) {
          await page.goto(path);
          // The page itself, not its loading state, which is narrow and would pass.
          await page.waitForLoadState("networkidle");
          await expect(page.getByTestId("app-loading")).toHaveCount(0);
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
          // The setting really is on, or all of this would pass at the normal size.
          expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${path} at ${percent}%`).toBe(`${(16 * percent) / 100}px`);
          // What sticks out, named, so a failure says where to look.
          const sticksOut = await page.evaluate(() => {
            const inScroller = (e: Element) => {
              for (let p = e.parentElement; p; p = p.parentElement) if (["auto", "scroll", "hidden"].includes(getComputedStyle(p).overflowX) || getComputedStyle(p).position === "fixed") return true;
              return false;
            };
            return [...document.querySelectorAll("body *")]
              .filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5 && getComputedStyle(e).position !== "fixed" && e.getBoundingClientRect().width > 1 && !inScroller(e))
              .slice(0, 6)
              .map((e) => `${e.tagName.toLowerCase()}${e.getAttribute("data-testid") ? `[${e.getAttribute("data-testid")}]` : ""} ${Math.round(e.getBoundingClientRect().right)}`);
          });
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          // Soft: one run lists every page that needs a look.
          expect.soft({ path, percent, overflow, sticksOut }).toEqual({ path, percent, overflow: 0, sticksOut: [] });
          // Gutters and card padding stay what they are at the normal size: rem would triple
          // at 300 %, leaving 176 px of a 320 px phone for 48 px text (Web Tester, #201).
          const tripled = await page.evaluate(() => {
            const left = (e: Element) => parseFloat(getComputedStyle(e).paddingLeft);
            const cards = [...document.querySelectorAll('#main, #main [class*="rounded-3xl"], #main [class*="rounded-2xl"][class*="border"]')];
            return cards.filter((e) => left(e) > 24).slice(0, 6).map((e) => `${e.tagName.toLowerCase()} ${left(e)}`);
          });
          expect.soft({ path, percent, tripled }).toEqual({ path, percent, tripled: [] });
          // A negative margin must match the px padding it pairs with.
          const pulledOut = await page.evaluate(() => [...document.querySelectorAll("#main *")].filter((e) => Math.abs(parseFloat(getComputedStyle(e).marginLeft)) > 24 && parseFloat(getComputedStyle(e).marginLeft) < 0).slice(0, 6).map((e) => e.tagName.toLowerCase()));
          expect.soft({ path, percent, pulledOut }).toEqual({ path, percent, pulledOut: [] });
        }
      }
    } finally {
      await cleanup(email);
    }
  });
});

// The journal's other screens on a 320 px phone at the browser's own large text, in
// English and the longest two languages. Soft: one run lists everything that needs a
// look, named.
test("large text, set in the browser: Today after a mood, calendar, day, entry and writing stay inside a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(300_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  const textAt = (percent: number) => cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });

    // A past day with a check-in, and an entry, at the normal size.
    const day = await lastWeekMonday(email);
    await seedCheckIns(email, password, day, [{ offset: 0, mood: 3, sleep_hours: 7 }]);
    await page.goto("/app/write");
    await page.getByTestId("entry-text").fill("A few ordinary words about the day, to fill a line or two.");
    await page.getByTestId("entry-save").click();
    await expect(page).toHaveURL(/\/app$/);
    await page.locator('[data-testid^="today-entry-"]').first().click();
    // Opened from Today: the link says so (audit B), so the nav keeps Today.
    await expect(page).toHaveURL(/\/app\/entries\/[0-9a-f-]{36}\?from=%2Fapp$/);
    const entry = new URL(page.url()).pathname;

    // A moment a month ago, with a check-in, so On this day shows with its mood in words.
    // Not every day has one (the 31st, in a shorter month): then this part says so.
    const aMonthAgo = monthsBefore(await journalToday(email, password), 1);
    if (aMonthAgo) {
      await seedCheckIns(email, password, aMonthAgo, [{ offset: 0, mood: 3, sleep_hours: 7 }]);
      await page.goto(`/app/write?date=${aMonthAgo}`);
      await page.getByTestId("entry-text").fill("A moment worth seeing again, in a few ordinary words.");
      await page.getByTestId("entry-moment").click();
      await page.getByTestId("entry-save").click();
      await expect(page).not.toHaveURL(/\/app\/write/, { timeout: 15_000 });
    } else console.log("No day a month ago today: On this day isn't measured in this run.");

    await page.setViewportSize({ width: 320, height: 800 });
    const measure = async (screen: string, percent: number) => {
      await page.waitForLoadState("networkidle");
      await expect(page.getByTestId("app-loading")).toHaveCount(0);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      // The setting really is on, or all of this would pass at the normal size.
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), screen).toBe(`${(16 * percent) / 100}px`);
      const sticksOut = await page.evaluate(() => {
        const inScroller = (e: Element) => {
          for (let p = e.parentElement; p; p = p.parentElement) if (["auto", "scroll", "hidden"].includes(getComputedStyle(p).overflowX) || getComputedStyle(p).position === "fixed") return true;
          return false;
        };
        return [...document.querySelectorAll("body *")]
          .filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5 && getComputedStyle(e).position !== "fixed" && e.getBoundingClientRect().width > 1 && !inScroller(e))
          .slice(0, 6)
          .map((e) => `${e.tagName.toLowerCase()}${e.getAttribute("data-testid") ? `[${e.getAttribute("data-testid")}]` : ""} ${Math.round(e.getBoundingClientRect().right)}`);
      });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft({ screen, percent, overflow, sticksOut }).toEqual({ screen, percent, overflow: 0, sticksOut: [] });
    };

    // pt-BR too (the Reviewer, #325: the entry's top bar at 300 % in en and pt-BR).
    for (const [route, saved] of [["", "en"], ["/fr", "fr"], ["/de", "de"], ["/pt-br", "pt"]]) {
      await setProfileLocale(email, password, saved);
      for (const percent of [200, 300]) {
        await textAt(percent);
        await page.goto(`${route}/app`);
        await page.getByTestId("checkin-mood-3").click();
        await expect(page.getByTestId("checkin-sleep-quality-good")).toBeVisible();
        await measure(`${saved} Today after a mood`, percent);
        await page.goto(`${route}/app/timeline`);
        await page.getByTestId("timeline-view-calendar").click();
        await expect(page.getByTestId("month-calendar")).toBeVisible();
        // On this day sits above the calendar, so this measures it too.
        if (aMonthAgo) await expect(page.getByTestId("on-this-day-mood")).toBeVisible();
        await measure(`${saved} calendar`, percent);
        await page.goto(`${route}/app/timeline/${day}`);
        await measure(`${saved} day page`, percent);
        await page.goto(`${route}${entry}`);
        await expect(page.getByTestId("entry-body")).toBeVisible();
        await measure(`${saved} entry`, percent);
        await page.goto(`${route}/app/write`);
        await expect(page.getByTestId("entry-text")).toBeVisible();
        await measure(`${saved} writing`, percent);
        // A page's heading keeps its words whole at 200 %, and isn't smaller than the body.
        for (const path of ["/app/timeline", "/app/insights", "/app/me"]) {
          await page.goto(`${route}${path}`);
          const heading = page.getByRole("heading", { level: 1 });
          await expect(heading).toBeVisible();
          const size = await heading.evaluate((h) => {
            const style = getComputedStyle(h);
            const ruler = document.createElement("canvas").getContext("2d")!;
            ruler.font = style.font;
            // The heading's own tracking, and the room it has: Insights' sizes to its text.
            ruler.letterSpacing = style.letterSpacing;
            return { widest: Math.max(...(h.textContent ?? "").split(" ").map((w) => ruler.measureText(w).width)), room: h.parentElement!.clientWidth, font: parseFloat(style.fontSize), body: parseFloat(getComputedStyle(document.documentElement).fontSize) };
          });
          expect.soft(size.font, `${saved} ${path} heading at ${percent}%`).toBeGreaterThanOrEqual(size.body);
          if (percent === 200) expect.soft(size.widest, `${saved} ${path} heading's words at 200%`).toBeLessThanOrEqual(size.room);
        }
        // Me's reminder reads whole in a 12-hour browser (this one's en-US), with its PM: a
        // clipped one makes 21:00 read "09:00" (Web Tester, #206).
        await page.goto(`${route}/app/me`);
        // Measured once it's laid out: read while the page is still arriving, it's 0 wide.
        const field = page.getByTestId("me-reminder-time");
        await expect(field).toBeVisible();
        await expect.poll(() => field.evaluate((input) => input.clientWidth), { message: `${saved} Me's time at ${percent}%` }).toBeGreaterThan(0);
        const time = await field.evaluate((input) => {
          const style = getComputedStyle(input);
          const ruler = document.createElement("canvas").getContext("2d")!;
          ruler.font = style.font;
          const needs = ruler.measureText("09:00 PM").width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.fontSize) * 1.5;
          return { needs: Math.ceil(needs), has: Math.floor(input.clientWidth) };
        });
        console.log(`Me's time, ${saved} at ${percent}%: needs ${time.needs}, has ${time.has}`);
        expect.soft(time.needs, `${saved} Me's time at ${percent}%`).toBeLessThanOrEqual(time.has);
      }
      // List, for the next person and the next language.
      await textAt(100);
      await page.goto(`${route}/app/timeline`);
      await page.getByTestId("timeline-view-list").click();
    }
  } finally {
    await cleanup(email);
  }
});

// The journal's couldn't-load state had its help below the first screen at 320 px and 300 %
// (Web Tester, #267): it's right under the heading now. Measured on the test-only page, the
// component alone inside the journal layout, as every journal page shows it.
test("large text, set in the browser: the couldn't-load state's help is in the first view on a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(120_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    // fr and es too: their Try again pushed the page sideways at 300 % (Web Tester, #269).
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/fr", "fr"], ["/es", "es"]] as const) {
      await setProfileLocale(email, password, saved);
      for (const percent of [100, 300]) {
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
        await page.goto(`${route}/app/test/unavailable`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${saved} at ${percent} %: nothing sideways`).toBe(0);
        const retry = (await page.getByTestId("try-again").boundingBox())!;
        expect(retry.x + retry.width, `${saved} at ${percent} %: Try again inside the width`).toBeLessThanOrEqual(320.5);
        await expect(page.getByTestId("journal-unavailable"), `${saved} at ${percent} %`).toBeVisible();
        const box = (await page.getByTestId("journal-unavailable-help").boundingBox())!;
        // Above the fixed tab bar, which covers the window's foot on a phone.
        const bar = (await page.locator("nav.fixed").first().boundingBox())?.y ?? 640;
        expect(box.y, `${saved} at ${percent} %: help's top in the first view`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${saved} at ${percent} %: help's bottom above the tab bar (${Math.round(bar)} px)`).toBeLessThanOrEqual(Math.min(640, bar));
        expect(box.x + box.width, `${saved} at ${percent} %: help inside the width`).toBeLessThanOrEqual(320.5);
      }
    }
  } finally {
    await cleanup(email);
  }
});

// A column of letters under an X above the window, and Not now 1,660 px down (Web Tester, #218).
test("large text, set in the browser: the milestone's title, X and Not now stay usable on a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  const textAt = (percent: number) => cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    // 30 days journaled, all in the past: the first milestone.
    const day = await lastWeekMonday(email);
    await seedCheckIns(email, password, day, Array.from({ length: 30 }, (_, i) => ({ offset: -i, mood: 3 })));
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: "reduce" });

    // Not on Today any more: at the top of Timeline's list, above On this day (Vitor, 14 Nov).
    await page.goto("/app");
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("milestone-card")).toHaveCount(0);
    for (const percent of [100, 200, 300]) {
      await textAt(percent);
      await page.goto("/app/timeline");
      const card = page.getByTestId("milestone-card");
      await expect(card, `${percent} %`).toBeVisible({ timeout: 15_000 });
      const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      const shape = await box("milestone-card");
      expect(shape.y, `${percent} %: the card's top is in the window`).toBeGreaterThanOrEqual(0);
      const close = await box("milestone-close");
      expect(close.y, `${percent} %: the X is in the window`).toBeGreaterThanOrEqual(0);
      expect(close.x + close.width, `${percent} %: the X is in the card`).toBeLessThanOrEqual(shape.x + shape.width);
      expect(close.width, `${percent} %: the X stays its size`).toBe(44);
      const title = (await page.locator("#milestone-title").boundingBox())!;
      expect(title.width, `${percent} %: the title keeps its width`).toBeGreaterThanOrEqual(150);
      const notNow = await box("milestone-not-now");
      expect(notNow.y + notNow.height, `${percent} %: Not now is in view on opening`).toBeLessThanOrEqual(shape.y + shape.height);
      expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth), `${percent} %: no sideways scroll in the card`).toBe(0);
    }
    await page.getByTestId("milestone-close").click();
    await expect(page.getByTestId("milestone-card")).toBeHidden();
  } finally {
    await cleanup(email);
  }
});

// Two columns cut the mood off: "Bad" read "Bac" at 200 %, and it was gone at 300 % (Web Tester).
test("large text, set in the browser: the check-in conflict dialog shows the whole mood on a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(300_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  const textAt = (percent: number) => cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    const today = await journalToday(email, password);
    await seedCheckIns(email, password, today, [{ offset: 0, mood: 4 }]);
    await page.setViewportSize({ width: 320, height: 640 });

    for (const [route, saved] of [["", "en"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/th", "th"], ["/vi", "vi"], ["/id", "id"]]) {
      await setProfileLocale(email, password, saved);
      for (const percent of [100, 200, 300]) {
        await textAt(percent);
        await page.goto(`${route}/app`);
        await page.getByTestId("checkin-edit").click();
        await page.getByTestId("checkin-mood-2").click();
        // Changed elsewhere while this copy was open: the save asks, with both versions.
        await seedCheckIns(email, password, today, [{ offset: 0, mood: percent === 200 ? 3 : 5 }]);
        const fontSize = (el: Element) => getComputedStyle(el).fontSize;
        expect(await page.getByTestId("checkin-save").evaluate(fontSize), `Save, ${route} ${percent} %`).toBe(percent === 100 ? "16px" : "32px");
        await page.getByTestId("checkin-save").click();
        await expect(page.getByTestId("checkin-conflict-dialog"), `${route} ${percent} %`).toBeVisible({ timeout: 15_000 });
        // Stops growing like the page behind it, nothing's cut off, and both choices can be reached.
        const dialog = page.getByTestId("checkin-conflict-dialog");
        expect(await dialog.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el.querySelector("h2")!).fontSize, getComputedStyle(el.querySelector("[data-testid=checkin-conflict-date]")!).fontSize, el.scrollWidth - el.clientWidth]), `the dialog, ${route} ${percent} %`).toEqual(percent === 100 ? ["16px", "18px", "14px", 0] : ["32px", "35.2px", "28px", 0]);
        for (const id of ["checkin-conflict-use-other", "checkin-conflict-keep-mine"]) {
          await page.getByTestId(id).scrollIntoViewIfNeeded();
          await expect(page.getByTestId(id), `${id}, ${route} ${percent} %`).toBeInViewport();
        }
        for (const side of ["mine", "other"]) {
          const where = `${route || "/"} ${percent} %, ${side}`;
          const card = page.getByTestId(`checkin-conflict-${side}`);
          const word = page.getByTestId(`checkin-conflict-${side}-mood`);
          // Stops growing at about 200 % (decision 231), and the same at normal size.
          expect(await card.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el.querySelector("p")!).fontSize]), where).toEqual(percent === 100 ? ["16px", "14px"] : ["32px", "28px"]);
          await expect(word, where).toHaveText(/\S/);
          const fit = await word.evaluate((el, cardId) => {
            // Word by word: "Pas bien" may wrap between its words, never inside one.
            const text = el.firstChild as Text;
            const rects = [...text.data.matchAll(/\S+/g)].map((m) => {
              const range = document.createRange();
              range.setStart(text, m.index);
              range.setEnd(text, m.index + m[0].length);
              return [...range.getClientRects()];
            });
            const box = document.querySelector(`[data-testid="${cardId}"]`)!.getBoundingClientRect();
            const all = rects.flat();
            return {
              wordsSplit: rects.filter((r) => r.length !== 1).length,
              inside: all.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5),
              inWindow: all.every((r) => r.right <= innerWidth + 0.5),
            };
          }, `checkin-conflict-${side}`);
          expect.soft(fit, where).toEqual({ wordsSplit: 0, inside: true, inWindow: true });
          await expect(card, where).toBeVisible();
        }
        if (percent > 100) {
          const mine = (await page.getByTestId("checkin-conflict-mine").boundingBox())!;
          const other = (await page.getByTestId("checkin-conflict-other").boundingBox())!;
          expect.soft(other.y, `${route || "/"} ${percent} %: stacked`).toBeGreaterThan(mine.y + mine.height - 1);
        }
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${route || "/"} ${percent} %`).toBe(0);
        await page.getByTestId("checkin-conflict-use-other").click();
        await expect(page.getByTestId("checkin-conflict-dialog")).toHaveCount(0);
      }
    }
    // On a phone the entry's visible Save is the top one: the bottom one is hidden (Web Tester, #253).
    // Its words stay whole: "Enregistr / er" was French's at 32 px, with too much padding.
    const splitWords = (el: Element) => {
      if (!el.isConnected) return null;
      const text = el.firstChild!;
      return [...(text.textContent ?? "").matchAll(/\S+/g)].filter((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        return new Set([...range.getClientRects()].map((rect) => rect.top)).size > 1;
      }).map((word) => word[0]);
    };
    for (const [route, saved] of [["", "en"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/th", "th"], ["/vi", "vi"], ["/id", "id"]]) {
      await setProfileLocale(email, password, saved);
      for (const percent of [100, 300]) {
        const where = `${route || "/"} ${percent} %`;
        await textAt(percent);
        await page.goto(`${route}/app/write`);
        const top = page.getByTestId("entry-save-top");
        await expect(top).toBeVisible();
        await expect(page.getByTestId("entry-save")).toBeHidden();
        const size = percent === 100 ? "16px" : "32px";
        for (const button of [top, page.getByTestId("entry-cancel")]) {
          // Both retry: the page can swap the button out as it settles, and a detached one reads as "".
          await expect(button, where).toHaveCSS("font-size", size);
          await expect.poll(() => button.evaluate(splitWords), where).toEqual([]);
        }
      }
    }
  } finally {
    await cleanup(email);
  }
});

// Every new account passes through Set up; its time field was 151 px past a 320 px
// phone at 300 % (Web Tester, #206).
test("large text, set in the browser: Set up stays inside a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    const cdp = await page.context().newCDPSession(page);
    await page.setViewportSize({ width: 320, height: 800 });
    for (const [route, saved] of [["", "en"], ["/fr", "fr"], ["/de", "de"]]) {
      await setProfileLocale(email, password, saved);
      for (const percent of [200, 300]) {
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
        await page.goto(`${route}/setup`);
        await expect(page.getByTestId("setup-done")).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect.soft({ saved, percent, overflow }).toEqual({ saved, percent, overflow: 0 });
        // The time reads whole in a 12-hour browser (this one's en-US): its text, sides and
        // picker icon, measured. A clipped PM makes 21:00 read "09:00" (Web Tester, #206).
        const time = await page.getByTestId("setup-reminder-time").evaluate((input) => {
          const style = getComputedStyle(input);
          const ruler = document.createElement("canvas").getContext("2d")!;
          ruler.font = style.font;
          const needs = ruler.measureText("09:00 PM").width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.fontSize) * 1.5;
          return { needs: Math.ceil(needs), has: Math.floor(input.clientWidth), font: style.fontSize };
        });
        console.log(`Set up's time, ${saved} at ${percent}%: needs ${time.needs}, has ${time.has}, font ${time.font}`);
        expect.soft(time.needs, `${saved} at ${percent}%`).toBeLessThanOrEqual(time.has);
      }
    }
  } finally {
    await cleanup(email);
  }
});

// Someone has to dial it: a number never breaks across lines, and its line stays at 28 px or more (#247, UX).
// Tagged: ci.yml runs it where the numbers or the card change, and daily.
test("large text: every help number on the list stays whole on a phone", { tag: "@help-numbers" }, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  // 8 languages since th, vi and id (4.0 min for 7 on CI).
  test.setTimeout(480_000);
  const email = newEmail();
  const cdp = await page.context().newCDPSession(page);
  try {
    const password = await accountAtSetup(page, email);
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    const saveProfile = await profileSaver(email, password);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48, fixed: 39 } });
    // The help button on Me: its words whole, at the capped size, and on the first screen.
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 640 });
      for (const [route, saved] of [["/en", "en"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/th", "th"], ["/vi", "vi"], ["/id", "id"]]) {
        await saveProfile({ p_locale: saved });
        await page.goto(`${route}/app/me`);
        const button = await page.getByTestId("me-get-help").evaluate((el) => {
          const text = el.firstChild as Text;
          // Thai has no spaces: Chromium breaks it between dictionary words (ICU), so its words are Intl.Segmenter's.
          const words = document.documentElement.lang === "th"
            ? [...new Intl.Segmenter("th", { granularity: "word" }).segment(text.data)].filter((s) => s.isWordLike).map((s) => Object.assign([s.segment], { index: s.index }))
            : [...text.data.matchAll(/\S+/g)];
          const split = words.filter((word) => {
            const range = document.createRange();
            range.setStart(text, word.index);
            range.setEnd(text, word.index + word[0].length);
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1;
          }).map((word) => word[0]);
          return { split, size: parseFloat(getComputedStyle(el).fontSize) <= Math.max(innerWidth / 10, 32), onScreen: el.getBoundingClientRect().bottom <= innerHeight };
        });
        expect.soft(button, `Me's help button, ${route} at ${width} px`).toEqual({ split: [], size: true, onScreen: true });
      }
    }
    for (const { code, helpline, emergency } of countries.countries) {
      await saveProfile({ p_country: code });
      // /en, not /: from /pt-br the cookie sends / back there, and the saved-language page won't
      // move to the same language twice in a row, so it stays on its link (#179).
      for (const [route, saved] of [["/en", "en"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/th", "th"], ["/vi", "vi"], ["/id", "id"]]) {
        await saveProfile({ p_locale: saved });
        await page.goto(`${route}/app/me`);
        await page.getByTestId("me-get-help").click({ timeout: 15_000 });
        await expect(page.getByTestId("safety-card"), `${code} ${route}`).toBeVisible();
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 640 });
          for (const [id, display] of [["safety-call-helpline", helpline?.display], ["safety-call-emergency", emergency?.display]]) {
            if (!display) continue;
            const fit = await page.getByTestId(id!).evaluate((el, plain) => {
              // With plain spaces, as they're copied.
              const number = el.querySelector("[data-help-number]");
              if (number?.textContent !== plain) return { found: false };
              // The brackets stay with it.
              const before = number.previousSibling as Text | null;
              const after = number.nextSibling as Text | null;
              const range = document.createRange();
              if (before?.data.endsWith("(")) range.setStart(before, before.data.length - 1);
              else range.setStartBefore(number);
              if (after?.data.startsWith(")")) range.setEnd(after, 1);
              else range.setEndAfter(number);
              const rects = [...range.getClientRects()];
              const box = el.closest("[data-testid=safety-card]")!;
              const inner = box.getBoundingClientRect().right - parseFloat(getComputedStyle(box).paddingRight);
              return {
                found: true,
                lines: new Set(rects.map((rect) => Math.round(rect.top))).size,
                inside: rects.every((rect) => rect.right <= inner + 1),
                readable: parseFloat(getComputedStyle(el).fontSize) >= 28,
              };
            }, display);
            expect.soft(fit, `${code} ${id} ${route} at ${width} px`).toEqual({ found: true, lines: 1, inside: true, readable: true });
          }
          if (width === 320) {
            const first = await page.getByTestId("safety-card").evaluate(firstLinkOnScreen);
            expect.soft(first.tappable, `${code}'s first help line can be tapped on the first screen, ${route}`).toBe(true);
            expect.soft(first.over, `px of ${code}'s first help line past the first screen, ${route}`).toBeLessThanOrEqual(FIRST_LINK_OVER[`${code} ${route}`] ?? 0);
            if (first.over > 0) console.log(`${code} ${route}: first help line ${first.over} px under the fade`);
          }
        }
      }
    }
  } finally {
    await cleanup(email);
  }
});

// Print this month at 320 px and 300 % (Web Tester, #274): the help button and the month's title
// stay inside the page (an automatic layout table grew to the title's longest word and carried
// the button 43 px past it), help in the first view, nothing to scroll sideways.
// The Timeline doesn't move once it has painted (the Web Tester's performance pass, 12 Nov: CLS
// 0.176 about 5 s in, when "Share this month" appeared after its count and wrapped the month's
// header). A month with enough check-ins for a card, on a phone: every layout shift not caused by
// input, summed over 8 s after landing.
test("the Timeline doesn't shift when Share this month arrives (CLS)", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  test.skip(browserName !== "chromium", "layout-shift entries are Chromium's");
  const email = newEmail();
  try {
    // Signing in lands on Today now (Setup is later, #314): no Setup to finish first.
    const password = await accountAtSetup(page, email);
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    // Five check-ins on the 1st to the 5th of last month: always past, one month, enough for a card.
    const today = await journalToday(email, password);
    const first = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    first.setUTCMonth(first.getUTCMonth() - 1);
    const month = first.toISOString().slice(0, 7);
    await seedCheckIns(email, password, `${month}-01`, [0, 1, 2, 3, 4].map((offset) => ({ offset, mood: 4 })));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const w = window as unknown as { __shift: number };
      w.__shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!entry.hadRecentInput) w.__shift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("/app/timeline");
    // The share link has arrived (its count is done)...
    await expect(page.getByTestId(`timeline-share-${month}`)).toBeVisible({ timeout: 15_000 });
    // ...and a few more seconds for anything later.
    await page.waitForTimeout(8_000);
    const shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
    console.log(`Timeline CLS after landing: ${shift.toFixed(4)}`);
    expect(shift).toBeLessThanOrEqual(0.01);
  } finally {
    await cleanup(email);
  }
});

test("large text, set in the browser: Print this month stays inside a 320 px phone, help first", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(180_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    const month = (await journalToday(email, password)).slice(0, 7);
    await page.setViewportSize({ width: 320, height: 640 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      for (const percent of [100, 300]) {
        const where = `${saved} at ${percent} %`;
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
        await page.goto(`${route}/app/print/${month}`);
        const help = page.getByTestId("print-get-help");
        await expect(help, where).toBeVisible();
        const box = (await help.boundingBox())!;
        expect(box.x + box.width, `${where}: help inside the width`).toBeLessThanOrEqual(320.5);
        expect(box.y + box.height, `${where}: help in the first view`).toBeLessThanOrEqual(640);
        const title = (await page.locator("h1").first().boundingBox())!;
        expect(title.x + title.width, `${where}: the title inside the width`).toBeLessThanOrEqual(320.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: no sideways scroll`).toBeLessThanOrEqual(320);
      }
    }
    // No serious or critical axe violation, at 320 and 1280 px, at the normal size (UX, 2026-11-12).
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Print this month (${saved})`, async () => {
        await page.goto(`${route}/app/print/${month}`);
        await expect(page.getByTestId("print-get-help")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// The shortcuts dialog (?) at 200 % on a 320 px phone, in German (#391, the Web Tester's pass; UX: stack the rows at
// large text). Each row is the key, then its label full width under it; no label breaks inside a word (only at a
// space or its soft hyphen), and the dialog never scrolls sideways.
test("large text: the shortcuts dialog at 200 % on a 320 px phone stacks its rows, de", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password, { locale: "de" });
    await confirmEmail(email);
    await page.goto("/de/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/de\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), "the text really is at 200 %").toBe("32px");
    await page.keyboard.press("?");
    const dialog = page.getByTestId("shortcuts-dialog");
    await expect(dialog).toBeVisible();
    const report = await dialog.evaluate((d) => {
      const rows = [...d.querySelectorAll('[data-testid="shortcuts-row"]')];
      // Where each label's text breaks to a new line: the characters on either side of every break.
      const breaks = (el: Element) => {
        const text = el.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) return [];
        const s = text.textContent ?? "";
        const range = document.createRange();
        const tops: number[] = [];
        for (let i = 0; i < s.length; i++) {
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const r = range.getClientRects()[0];
          tops.push(r ? Math.round(r.top) : NaN);
        }
        const out: string[] = [];
        for (let i = 1; i < s.length; i++) if (tops[i]! > tops[i - 1]! + 2) out.push(`${s[i - 1]}|${s[i]}`);
        return out;
      };
      return {
        overflow: d.scrollWidth - d.clientWidth,
        rows: rows.map((row) => {
          const key = row.querySelector("kbd")!.getBoundingClientRect();
          const label = row.querySelector("dd")!;
          return { key: row.querySelector("kbd")!.textContent, stacked: label.getBoundingClientRect().top >= key.bottom - 1, breaks: breaks(label) };
        }),
      };
    });
    console.log(`Shortcuts dialog at 200 %, de: ${JSON.stringify(report)}`);
    expect(report.overflow, "the dialog doesn't scroll sideways").toBeLessThanOrEqual(0);
    expect(report.rows.length).toBeGreaterThanOrEqual(5);
    for (const row of report.rows) {
      expect(row.stacked, `${row.key}: the label under its key`).toBe(true);
      // A break is fine only after a space or at the soft hyphen.
      for (const at of row.breaks) expect(/^[ ­]\|| \|/.test(at) || at.endsWith("| "), `${row.key}: breaks inside a word at ${at}`).toBe(true);
    }
  } finally {
    await cleanup(email);
  }
});

// Me's overflow-wrap:anywhere (the Web Tester's V9, id in WebKit at 320 px / 200 %) may change nothing where nothing
// overflowed (UX, 7 Dec): Me is laid out as shipped and again with overflow-wrap:normal, and every text's line breaks
// must be the same. anywhere also lowers min-content widths, so a flex row could otherwise shrink a label and cut a
// word even at the normal size (the Reviewer). en and de, at 320 px / 200 % and at 390 and 1280 px / 100 %.
test("Me's long-word rule changes no line break in en or de, at 200 % on a phone or at the normal size", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  for (const locale of ["en", "de"] as const) {
    const email = newEmail();
    const password = newPassword();
    const route = locale === "en" ? "" : `/${locale}`;
    try {
      await signedUpUnconfirmed(email, password, { locale });
      await confirmEmail(email);
      await page.goto(`${route}/sign-in`);
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.locator("main form button[type=submit]").first().click();
      await expect(page).toHaveURL(new RegExp(`${route}/app$`), { timeout: 20_000 });
      const cdp = await page.context().newCDPSession(page);
      for (const [width, standard] of [[320, 32], [390, 16], [1280, 16]] as const) {
        await page.setViewportSize({ width, height: 800 });
        await cdp.send("Page.setFontSizes", { fontSizes: { standard, fixed: Math.round(standard * 0.8125) } });
        await page.goto(`${route}/app/me`);
        const me = page.getByTestId("me-sections");
        await expect(me).toBeVisible({ timeout: 15_000 });
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${locale} ${width}: the text size`).toBe(`${standard}px`);
        const report = await me.evaluate((root) => {
          // Every text node's line breaks: the characters on either side of each one.
          const breaks = () => {
            const out: string[] = [];
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            const range = document.createRange();
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              const s = n.textContent ?? "";
              if (!s.trim()) continue;
              let last = NaN;
              for (let i = 0; i < s.length; i++) {
                range.setStart(n, i);
                range.setEnd(n, i + 1);
                const r = range.getClientRects()[0];
                if (!r) continue;
                if (!Number.isNaN(last) && r.top > last + 2) out.push(`"${s.trim().slice(0, 30)}": ${s[i - 1]}|${s[i]}`);
                last = r.top;
              }
            }
            return out;
          };
          const shipped = breaks();
          const sideways = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          (root as HTMLElement).style.overflowWrap = "normal";
          const without = breaks();
          (root as HTMLElement).style.overflowWrap = "";
          return { shipped, without, sideways };
        });
        console.log(`Me ${locale} ${width} px at ${standard * 6.25} %: ${report.shipped.length} break(s), sideways ${report.sideways}`);
        expect(report.sideways, `${locale} ${width} px: Me doesn't scroll sideways`).toBeLessThanOrEqual(0);
        expect(report.shipped, `${locale} ${width} px at ${standard * 6.25} %: the same line breaks as without overflow-wrap:anywhere`).toEqual(report.without);
      }
      await cdp.detach();
    } finally {
      await cleanup(email);
    }
  }
});

// The Plus screen at 300 % on a 320 × 640 phone (the Web Tester's long-language pass, UX 12 Nov):
// the table had a 36 px slit under a footer of 1,009 px. The page scrolls as a whole and the phone
// bar steps aside. UX, 20 Nov (#410), for large text where the page is a 13em column (320 px at
// 200 % and 300 %): "under the 13em breakpoint, no pinned footer. Instead an offer block (price, the
// renewal line, Start) sits right after the title/lead, before the feature table, so it's in view on
// landing at 320/300. The same block repeats at the end; never Start without the price and renewal
// next to it. Normal size unchanged." With Plus there's no offer, and Manage is at the end. Leaving
// gives the bar back.
test("large text: the Plus screen at 300 % on a 320 px phone, free and in the free week, en and de", async ({ page, browserName }) => {
  test.setTimeout(240_000);
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the Plus pages can't be read there");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48, fixed: 39 } });
    const inView = (testId: string) =>
      page.getByTestId(testId).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 0.5;
      });
    const open = async (route: string) => {
      await page.goto(`${route}/app/me/plus`);
      await expect(page.getByTestId("plus-title")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("plus-screen")).toHaveAttribute("data-large", "true");
      await expect(page.getByTestId("app-nav")).toBeHidden();
      // What sticks out, named, so a failure says where.
      const wide = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        sticksOut: [...document.querySelectorAll("main *")]
          .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5 && e.getBoundingClientRect().width > 1 && !e.classList.contains("sr-only"))
          .slice(0, 4)
          .map((e) => `${e.tagName.toLowerCase()}${e.getAttribute("data-testid") ? `[${e.getAttribute("data-testid")}]` : ""} "${(e.textContent ?? "").trim().slice(0, 24)}" ${Math.round(e.getBoundingClientRect().right)}`),
      }));
      expect(wide, `${route || "/en"}: nothing scrolls sideways`).toEqual({ overflow: 0, sticksOut: [] });
    };
    // No Price configured where this runs (CI has no Stripe; UX 13 Dec): the Plus screen shows no price, the line
    // saying so and Start off, never a typed one. That layout is checked here, in en and de, at 300 % on landing and
    // at the end; the priced checks below need a Price (Stripe test mode, or the Web Tester's Preview row).
    await open("");
    if ((await page.getByTestId("plus-top-unavailable").count()) > 0) {
      for (const [route, saved] of [["", "en"], ["/de", "de"]] as const) {
        if (!route) await page.context().clearCookies({ name: "NEXT_LOCALE" });
        await setProfileLocale(email, password, saved);
        await open(route);
        for (const id of ["plus-top-unavailable", "plus-top-start"]) expect(await inView(id), `${saved}, no price: ${id} on landing`).toBe(true);
        await expect(page.getByTestId("plus-top-start")).toBeDisabled();
        for (const id of ["plus-top-price", "plus-top-trial", "plus-top-renews"]) await expect(page.getByTestId(id), `${saved}, no price: no ${id}`).toHaveCount(0);
        await page.getByTestId("plus-footer").evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        for (const id of ["plus-unavailable", "plus-start"]) expect(await inView(id), `${saved}, no price, at the end: ${id} in view`).toBe(true);
        await expect(page.getByTestId("plus-start")).toBeDisabled();
      }
      console.log("Plus screen at 300 %: no Price configured here, so the no-price layout was checked; the priced checks need Stripe test mode");
      return;
    }
    // UX, 20 Nov (the fr re-check): "Test: fr/en/de/pt-BR all have the renewal line's bottom ≤ 640 on landing."
    // The profile keeps pt-br as "pt" (routing.dataLocale).
    for (const [route, saved] of [["", "en"], ["/de", "de"], ["/fr", "fr"], ["/pt-br", "pt"]] as const) {
      await setProfileLocale(email, password, saved);
      await open(route);
      // Free, a 13em column: nothing pinned (UX, 20 Nov, above).
      await expect(page.getByTestId("plus-screen")).toHaveAttribute("data-unpinned", "true");
      expect(await page.getByTestId("plus-footer").evaluate((el) => getComputedStyle(el).position), `${saved}: nothing pinned`).not.toBe("fixed");
      // On landing: the whole title, and under it the price, the renewal line and Start, all in view.
      const landing = await page.evaluate(() => {
        const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return { title: [Math.round(box("plus-title").top), Math.round(box("plus-title").bottom)], offerTop: Math.round(box("plus-offer-top").top), offerBottom: Math.round(box("plus-offer-top").bottom), viewport: window.innerHeight };
      });
      console.log(`Plus screen at 300 %, ${saved}, free: on landing ${JSON.stringify(landing)}`);
      expect(landing.title[0], `${saved}: the title's top on screen`).toBeGreaterThanOrEqual(0);
      expect(landing.title[1], `${saved}: the title above the offer`).toBeLessThanOrEqual(landing.offerTop);
      expect(await inView("plus-top-price"), `${saved}: the price on landing`).toBe(true);
      // With the free week, trial first (Vitor 13 Dec): "7 days free" above the price line, both in view with the rest.
      if ((await page.getByTestId("plus-top-trial").count()) > 0) expect(await inView("plus-top-trial"), `${saved}: 7 days free on landing`).toBe(true);
      expect(await inView("plus-top-renews"), `${saved}: the renewal line on landing`).toBe(true);
      expect(await inView("plus-top-start"), `${saved}: the button on landing`).toBe(true);
      // Before the feature table.
      expect(await page.evaluate(() => document.querySelector('[data-testid="plus-offer-top"]')!.getBoundingClientRect().bottom <= document.querySelector('[data-testid="plus-table"]')!.getBoundingClientRect().top + 0.5), `${saved}: the offer before the table`).toBe(true);
      await expect(page.getByTestId("plus-footer").getByTestId("plus-not-now")).toHaveCount(0);
      // The same block ends the Plus screen, after Not now: scrolled to, all three are in view at once.
      expect(await page.getByTestId("plus-screen").evaluate((el) => el.lastElementChild?.getAttribute("data-testid")), `${saved}: the price block ends the Plus screen`).toBe("plus-footer");
      await page.getByTestId("plus-footer").evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      for (const id of ["plus-price", "plus-renews", "plus-start"]) expect(await inView(id), `${saved}, at the end: ${id} in view`).toBe(true);
      if ((await page.getByTestId("plus-trial").count()) > 0) expect(await inView("plus-trial"), `${saved}, at the end: 7 days free in view`).toBe(true);
      const order = await page.evaluate(() => {
        const top = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().top;
        return { notNowFirst: top('[data-testid="plus-rest"] [data-testid="plus-not-now"]') < top('[data-testid="plus-price"]') };
      });
      expect(order, `${saved}: Not now before the end block`).toEqual({ notNowFirst: true });
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    // A short screen (320 × 480) at 300 %: the compact pinned part would leave the content under
    // 40 %, so nothing is pinned (UX 12 Nov, specs/plus.md): one scroll, ending with the price,
    // the renewal line and the button together, below Not now; nothing scrolls sideways.
    await page.setViewportSize({ width: 320, height: 480 });
    for (const [route, saved] of [["", "en"], ["/de", "de"]] as const) {
      // German is offered: an earlier /de visit left NEXT_LOCALE=de, which would send the unprefixed route to /de.
      if (!route) await page.context().clearCookies({ name: "NEXT_LOCALE" });
      await setProfileLocale(email, password, saved);
      await open(route);
      await expect(page.getByTestId("plus-screen")).toHaveAttribute("data-unpinned", "true");
      expect(await page.getByTestId("plus-footer").evaluate((el) => getComputedStyle(el).position), `${saved}: not pinned`).not.toBe("fixed");
      // The offer under the title as well (UX, 20 Nov: a 13em column).
      await expect(page.getByTestId("plus-offer-top").getByTestId("plus-top-start")).toBeVisible();
      // The three together at the end of the Plus content (the site's own footer follows the page,
      // as everywhere): scrolled to, all three are on screen at once.
      await page.getByTestId("plus-footer").evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      for (const id of ["plus-price", "plus-renews", "plus-start"]) expect(await inView(id), `${saved}, short screen, at the end: ${id} in view`).toBe(true);
      if ((await page.getByTestId("plus-trial").count()) > 0) expect(await inView("plus-trial"), `${saved}, short screen, at the end: 7 days free in view`).toBe(true);
      expect(await page.getByTestId("plus-screen").evaluate((el) => el.lastElementChild?.getAttribute("data-testid")), `${saved}: the price block ends the Plus screen`).toBe("plus-footer");
      const order = await page.evaluate(() => {
        const top = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().top;
        return { notNowFirst: top('[data-testid="plus-rest"] [data-testid="plus-not-now"]') < top('[data-testid="plus-price"]') };
      });
      expect(order, `${saved}, short screen: Not now before the price`).toEqual({ notNowFirst: true });
      console.log(`Plus screen at 300 % on 320 × 480, ${saved}, free: unpinned`);
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    // 200 % on 320 × 640 (UX 12 Nov, after the app's Plus screen gave its list too little room
    // there): free, en and de, the price, the renewal line and the button in view on landing. A
    // 320 px phone at 200 % is a 10em column, so since UX's 20 Nov ruling (#410, quoted above) nothing
    // is pinned there either: the offer sits under the title and again at the end.
    await page.setViewportSize({ width: 320, height: 640 });
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
    for (const [route, saved] of [["", "en"], ["/de", "de"]] as const) {
      // German is offered: an earlier /de visit left NEXT_LOCALE=de, which would send the unprefixed route to /de.
      if (!route) await page.context().clearCookies({ name: "NEXT_LOCALE" });
      await setProfileLocale(email, password, saved);
      await page.goto(`${route}/app/me/plus`);
      await expect(page.getByTestId("plus-title")).toBeVisible({ timeout: 15_000 });
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${saved}: the text really is at 200 %`).toBe("32px");
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const at200 = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="plus-screen"]')!;
        const offer = document.querySelector('[data-testid="plus-offer-top"]')?.getBoundingClientRect();
        return {
          large: root.hasAttribute("data-large"),
          unpinned: root.hasAttribute("data-unpinned"),
          offerBottom: offer ? Math.round(offer.bottom) : null,
          footerPosition: getComputedStyle(document.querySelector('[data-testid="plus-footer"]')!).position,
          viewport: window.innerHeight,
        };
      });
      console.log(`Plus screen at 200 %, ${saved}, free: ${JSON.stringify(at200)}`);
      expect(at200.unpinned, `${saved} at 200 %: a 10em column, nothing pinned`).toBe(true);
      expect(at200.footerPosition, `${saved} at 200 %: the end block not fixed`).not.toBe("fixed");
      for (const id of ["plus-top-price", "plus-top-renews", "plus-top-start"]) expect(await inView(id), `${saved} at 200 %: ${id} on landing`).toBe(true);
    }
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48, fixed: 39 } });
    // Not now really taps Not now on the short screen (the Web Tester, #311: when it stayed pinned
    // over 68 % of the screen, a tap on Not now landed on Start).
    await page.setViewportSize({ width: 320, height: 480 });
    await setProfileLocale(email, password, "de");
    await open("/de");
    await expect(page.getByTestId("plus-screen")).toHaveAttribute("data-unpinned", "true");
    await page.getByTestId("plus-rest").getByTestId("plus-not-now").scrollIntoViewIfNeeded();
    const hit = await page.getByTestId("plus-rest").getByTestId("plus-not-now").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("[data-testid]")?.getAttribute("data-testid");
    });
    expect(hit, "de, 320 × 480 at 300 %: the point under Not now is Not now").toBe("plus-not-now");
    await page.getByTestId("plus-rest").getByTestId("plus-not-now").click();
    await expect(page).toHaveURL(RegExp("/de/app/me$"), { timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    await grantPlusTrial(email);
    for (const [route, saved] of [["", "en"], ["/de", "de"]] as const) {
      // German is offered: an earlier /de visit left NEXT_LOCALE=de, which would send the unprefixed route to /de.
      if (!route) await page.context().clearCookies({ name: "NEXT_LOCALE" });
      await setProfileLocale(email, password, saved);
      await open(route);
      // In the free week: nothing pinned, so the content has the whole screen; Manage at the end.
      await expect(page.getByTestId("plus-footer")).toHaveCount(0);
      await page.getByTestId("plus-rest").getByTestId("plus-manage").scrollIntoViewIfNeeded();
      await expect(page.getByTestId("plus-manage")).toBeVisible();
    }
    // Leaving the Plus screen by its own close X (no reload) gives the phone bar back.
    await page.getByTestId("plus-close").click();
    await expect(page).toHaveURL(/\/app\/me$/, { timeout: 15_000 });
    await expect(page.getByTestId("app-nav")).toBeVisible({ timeout: 15_000 });
    expect(await page.evaluate(() => document.documentElement.hasAttribute("data-tabs-aside"))).toBe(false);
    // Normal size never hyphenates (UX, 20 Nov: "Kos- / ten- / los" at 100 % on 390 px, de). The wide table's Free and
    // Plus headings take their own width, on one line, and the feature names give up the room.
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/de/app/me/plus");
      await expect(page.getByTestId("plus-table")).toBeVisible({ timeout: 15_000 });
      const headings = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="plus-table"] thead th')].slice(1).map((th) => {
          const range = document.createRange();
          range.selectNodeContents(th);
          const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
          return { text: (th.textContent ?? "").trim(), hyphens: getComputedStyle(th).hyphens, lines };
        }),
      );
      expect(headings, `de at ${width} px, 100 %: Free and Plus whole, never hyphenated`).toEqual([
        { text: "Kostenlos", hyphens: "manual", lines: 1 },
        { text: "Plus", hyphens: "manual", lines: 1 },
      ]);
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on Moodbow Plus, its screen and sheet, at
// 320 and 1280 px, in en and pt-BR. Skipped, saying so, until staging has 028's entitlements.
test("axe: Moodbow Plus, its screen and sheet, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(300_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the Plus pages can't be read there");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Plus screen, free (${saved})`, async () => {
        await page.goto(`${route}/app/me/plus`);
        await expect(page.getByTestId("plus-screen")).toBeVisible({ timeout: 15_000 });
      });
      // Without Plus, Insights is the labelled example (#316): the example itself, its Year chip
      // (it switches the example), and the sample opening the Plus screen.
      await axeAtWidths(page, `Insights example, Year (${saved})`, async () => {
        await page.goto(`${route}/app/insights`);
        await page.getByTestId("insights-example-range-year").click();
        await expect(page.getByTestId("insights-example-range-year")).toHaveAttribute("aria-pressed", "true");
      });
      await axeAtWidths(page, `Plus screen, from the Insights example (${saved})`, async () => {
        await page.goto(`${route}/app/insights`);
        await page.getByTestId("insights-example-sample").click();
        await expect(page.getByTestId("plus-screen")).toBeVisible({ timeout: 15_000 });
      });
    }
    await grantPlusTrial(email);
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Plus screen, in the free week (${saved})`, async () => {
        await page.goto(`${route}/app/me/plus`);
        await expect(page.getByTestId("plus-screen")).toBeVisible({ timeout: 15_000 });
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on Plus's Year, All time and More patterns, at
// 320 and 1280 px, in en and pt-BR. Skipped, saying so, until staging has 028's entitlements.
test("axe: Plus's Year, All time and More patterns, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(300_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the Plus pages can't be read there");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await grantPlusTrial(email);
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Insights, Year (${saved})`, async () => {
        await page.goto(`${route}/app/insights?range=year`);
        await expect(page.getByTestId("insights-long-heading")).toBeVisible({ timeout: 15_000 });
      });
      await axeAtWidths(page, `Insights, All time (${saved})`, async () => {
        await page.goto(`${route}/app/insights?range=all`);
        await expect(page.getByTestId("insights-long-heading")).toBeVisible({ timeout: 15_000 });
      });
      await axeAtWidths(page, `More patterns (${saved})`, async () => {
        await page.goto(`${route}/app/insights?range=year`);
        // The card is always there; its "none yet" line sits inside it, so an .or() of the two matches both.
        await expect(page.getByTestId("insights-more-patterns-card")).toBeVisible({ timeout: 15_000 });
      });
    }
  } finally {
    await cleanup(email);
  }
});

// The prompt library by keyboard (the Web Tester's walk, UX 12 Nov): each step unmounts the button
// pressed, so focus goes where the reader goes next, never to <body>. Without Plus: Hard days only.
test("the prompt library by keyboard: focus follows each step, and Escape closes it", async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the library's Plus read can't run there");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (release/1.3.0, as the audit trial did for 1.2).
    await expect(page).toHaveURL(RegExp("/app$"), { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.goto("/app/write");
    const open = page.getByTestId("entry-library-open");
    const group = page.getByTestId("entry-library-group-hard-days");
    const prompt = page.getByTestId("entry-library-prompt");
    await expect(open).toBeVisible({ timeout: 15_000 });
    // Only once React has the button (it's server-rendered first): an Enter before hydration does
    // nothing, which once failed this run on CI (#284 ce1e193), not the code.
    await expect
      .poll(() => open.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))), { timeout: 15_000 })
      .toBe(true);
    // Open → the first group.
    await open.focus();
    await page.keyboard.press("Enter");
    await expect(group).toBeFocused();
    // A group → its prompt, read first, with the site's keyboard ring around it (UX, 12 Nov).
    await page.keyboard.press("Enter");
    await expect(prompt).toBeFocused();
    const outline = (el: Element) => {
      const s = getComputedStyle(el);
      return [el.matches(":focus-visible"), s.outlineStyle, s.outlineWidth, s.outlineOffset, s.outlineColor].join(" ");
    };
    const promptRing = await prompt.evaluate(outline);
    expect(promptRing).toMatch(/^true solid 2px 3px /);
    // The same ring as every other keyboard target: Back's, in the same colour.
    // Use this, Another, then Back: Tab three times from the prompt.
    for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
    const back = page.getByTestId("entry-library-back");
    await expect(back).toBeFocused();
    expect(await back.evaluate(outline)).toBe(promptRing);
    // Back → the group they came from.
    await page.getByTestId("entry-library-back").focus();
    await page.keyboard.press("Enter");
    await expect(group).toBeFocused();
    // Escape, from the prompt → closed, on "Need a prompt?".
    await page.keyboard.press("Enter");
    await expect(prompt).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("entry-library")).toHaveCount(0);
    await expect(open).toBeFocused();
    // Use this → the entry box, where they'll write.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.getByTestId("entry-library-use").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("entry-library")).toHaveCount(0);
    await expect(page.getByTestId("entry-text")).toBeFocused();
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on the PDF journal page, at
// 320 and 1280 px, in en and pt-BR. Skipped, saying so, until staging has 028's entitlements.
test("axe: the PDF journal page, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(300_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the Plus pages can't be read there");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await grantPlusTrial(email);
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `PDF journal (${saved})`, async () => {
        await page.goto(`${route}/app/me/journal-pdf`);
        await expect(page.getByTestId("pdf-get-help")).toBeVisible({ timeout: 15_000 });
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on Year in review, at
// 320 and 1280 px, in en and pt-BR. Skipped, saying so, until staging has 028's entitlements.
test("axe: Year in review, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(300_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the Plus pages can't be read there");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await grantPlusTrial(email);
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Year in review (${saved})`, async () => {
        await page.goto(`${route}/app/insights/review`);
        await expect(page.getByTestId("review-get-help")).toBeVisible({ timeout: 15_000 });
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on Appearance with themes, at
// 320 and 1280 px, in en and pt-BR. Skipped, saying so, until staging has 028's entitlements.
test("axe: Appearance with themes, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(300_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the Plus pages can't be read there");
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Appearance, free (the lock) (${saved})`, async () => {
        await page.goto(`${route}/app/me`);
        await expect(page.getByTestId("me-palettes")).toBeVisible({ timeout: 15_000 });
      });
    }
    await grantPlusTrial(email);
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Appearance, the themes (${saved})`, async () => {
        await page.goto(`${route}/app/me`);
        await expect(page.getByTestId("me-palettes")).toBeVisible({ timeout: 15_000 });
      });
    }
  } finally {
    await cleanup(email);
  }
});

// The reminder time's picker button is the browser's own part inside the field: with focus on it
// the field isn't :focus-visible, and its ring went (WCAG 2.4.7, Web Tester's keyboard pass,
// 12 Nov). Tab through each time field's own stops (hours, minutes, AM/PM, the picker): the
// ring is drawn at every one while focus is inside it. Set up's, then Me's.
test("keyboard: a time field shows its ring at every stop inside it, the picker button too", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the stops inside a time field are Chromium's");
  const email = newEmail();
  const password = newPassword();
  const ringThroughout = async (testId: string, where: string) => {
    const field = page.getByTestId(testId);
    await field.focus();
    let stops = 0;
    for (let i = 0; i < 8; i++) {
      const state = await field.evaluate((input) => ({ inside: document.activeElement === input, outline: getComputedStyle(input).outlineStyle }));
      if (!state.inside) break;
      stops++;
      expect.soft(state.outline, `${where}, stop ${stops}: the ring`).toBe("solid");
      await page.keyboard.press("Tab");
    }
    console.log(`${where}: ${stops} stops inside the field, each with the ring`);
    // Hours, minutes and the picker at least (a 12-hour browser adds AM/PM).
    expect(stops, `${where}: Tab went through the field's own stops`).toBeGreaterThanOrEqual(3);
  };
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(RegExp("/app$"), { timeout: 20_000 });
    await page.goto("/setup");
    // After first use the reminder is off (the protective default), so its time field is disabled:
    // turn it on first, as someone choosing a time would.
    await page.getByTestId("setup-reminder-off").uncheck();
    await expect(page.getByTestId("setup-reminder-time")).toBeEnabled();
    await ringThroughout("setup-reminder-time", "Set up's reminder time");
    await page.getByTestId("setup-done").click();
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.goto("/app/me");
    await expect(page.getByTestId("me-reminder-time")).toBeEnabled({ timeout: 15_000 });
    // The section takes no input until the page's code has run (useUntilLoaded: inert, which
    // toBeEnabled doesn't see), so a focus before that never lands: wait for it (#266, #286).
    await expect(page.locator('section[aria-labelledby="me-reminder"]')).not.toHaveAttribute("inert", { timeout: 15_000 });
    await ringThroughout("me-reminder-time", "Me's reminder time");
  } finally {
    await cleanup(email);
  }
});

// Write in the first view at large text (UX, 2026-11-12; the pilot checklist's known shortfall):
// at 320 px / 300 % the check-in card runs to ~1,400 px, so Write is also offered under the date.
// It shows only when the text is large for the screen (an em media query), never at 100 %; the
// card and the Write button below it stay as they are.
test("large text, set in the browser: Write is in Today's first view at 320 px, and only at large text", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(180_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    for (const percent of [100, 150, 200, 300]) {
      const where = `${percent} %`;
      // Whole pixels: CDP refuses 19.5 (13 px at 150 %).
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: Math.round((16 * percent) / 100), fixed: Math.round((13 * percent) / 100) } });
      await page.goto("/app");
      await expect(page.getByTestId("checkin-card"), where).toBeVisible();
      // A privacy-change notice out (app_config.policy_notice_v2_id, e.g. on staging during a Tester row,
      // or before the AI features apply) sits above the header until it's dismissed: Got it first, then
      // measure Today as everyone sees it afterwards (UX, 19 Nov). Once per account, so only the first
      // size meets it.
      const notice = page.getByTestId("policy-notice");
      if ((await notice.count()) > 0) {
        await page.getByTestId("policy-notice-dismiss").click();
        await expect(notice, where).toHaveCount(0);
      }
      // The card's own Write is always there, after it.
      await expect(page.getByTestId("today-write"), where).toHaveCount(1);
      const top = page.getByTestId("today-write-top");
      // Today's standing help (UX & PM, 13 Nov): the lifebuoy at every size, 48 px, in the header's
      // first row and inside the width, beside (never over) the greeting and Write at the top.
      const help = page.getByTestId("today-help");
      await expect(help, where).toBeVisible();
      await expect(help, where).toHaveAccessibleName(messages.me.meGetHelpNow);
      const lifebuoy = (await help.boundingBox())!;
      const title = (await page.getByTestId("today-greeting").boundingBox())!;
      console.log(`Today ${where}: help ${Math.round(lifebuoy.x)},${Math.round(lifebuoy.y)} ${Math.round(lifebuoy.width)}×${Math.round(lifebuoy.height)} px; greeting ends at x ${Math.round(title.x + title.width)}`);
      expect(lifebuoy.width, `${where}: help 48 px wide`).toBeGreaterThanOrEqual(48);
      expect(lifebuoy.height, `${where}: help 48 px high`).toBeGreaterThanOrEqual(48);
      expect(lifebuoy.x + lifebuoy.width, `${where}: help inside the width`).toBeLessThanOrEqual(320.5);
      expect(lifebuoy.y, `${where}: help on the greeting's row`).toBeLessThan(title.y + title.height);
      expect(title.x + title.width, `${where}: the greeting stops before the help`).toBeLessThanOrEqual(lifebuoy.x);
      if (percent === 100) {
        await expect(top, `${where}: no second Write`).toBeHidden();
        continue;
      }
      await expect(top, where).toBeVisible();
      await expect(top, where).toHaveText(messages.entry.writeButton);
      const box = (await top.boundingBox())!;
      const bar = (await page.getByRole("navigation", { name: messages.app.appName }).boundingBox())!;
      // Measured first, so the log says what changed even when a check below fails.
      const card = (await page.getByTestId("checkin-card").boundingBox())!;
      const below = (await page.getByTestId("today-write").boundingBox())!;
      console.log(`Today ${where}: Write at the top ${Math.round(box.y)}–${Math.round(box.y + box.height)} px; the card ${Math.round(card.y)}–${Math.round(card.y + card.height)} px; the Write below it at ${Math.round(below.y)} px; first view ends at ${Math.round(bar.y)} px`);
      expect(box.y + box.height, `${where}: Write above the tab bar, in the first view`).toBeLessThanOrEqual(bar.y);
      expect(box.x + box.width, `${where}: Write inside the width`).toBeLessThanOrEqual(320.5);
      expect(box.height, `${where}: a big enough target`).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, `${where}: Write at the top stops before the help`).toBeLessThanOrEqual(lifebuoy.x);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: no sideways scroll`).toBeLessThanOrEqual(320);
    }
    // It opens the editor, as the other one does.
    await page.getByTestId("today-write-top").click();
    await expect(page.getByTestId("entry-text")).toBeVisible({ timeout: 15_000 });

    // 200 % browser zoom on a laptop (1280 × 800 → 640 × 400 CSS px), normal text: the help sits
    // at the header's end, on the greeting's row, and the card's Write is still on Today.
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
    await page.setViewportSize({ width: 640, height: 400 });
    await page.goto("/app");
    await expect(page.getByTestId("checkin-card")).toBeVisible();
    const zoomHelp = (await page.getByTestId("today-help").boundingBox())!;
    const zoomTitle = (await page.getByTestId("today-greeting").boundingBox())!;
    expect(zoomHelp.x + zoomHelp.width, "200 % zoom: help inside the width").toBeLessThanOrEqual(640.5);
    expect(zoomHelp.y, "200 % zoom: help on the greeting's row").toBeLessThan(zoomTitle.y + zoomTitle.height);
    expect(zoomTitle.x + zoomTitle.width, "200 % zoom: the greeting stops before the help").toBeLessThanOrEqual(zoomHelp.x);
    await expect(page.getByTestId("today-write")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "200 % zoom: no sideways scroll").toBeLessThanOrEqual(640);

    // It opens Me's help card (neutral), and Close brings focus back to it.
    await page.getByTestId("today-help").click();
    await expect(page.getByTestId("safety-card")).toBeVisible();
    await expect(page.getByTestId("safety-card")).toContainText(messages.safety.safetyBodyNeutral);
    await page.getByTestId("safety-close").click();
    await expect(page.getByTestId("safety-card")).toBeHidden();
    await expect(page.getByTestId("today-help")).toBeFocused();

    // No serious or critical axe violation on Today, at 320 and 1280 px (UX, 13 Nov).
    await axeAtWidths(page, "Today with its help button", async () => {
      await page.goto("/app");
      await expect(page.getByTestId("today-help")).toBeVisible();
    });
  } finally {
    await cleanup(email);
  }
});

// Insights become Plus (14 Nov): a free person sees the labelled EXAMPLE, and the word "EXAMPLE" is
// whole at 320 and 1280 px (Vitor), in en and de. Skipped, saying so, until staging has 028's
// entitlements (without them Plus can't be read, and Insights shows their own, as ruling 5 says).
test("Insights for a free person: the example, its watermark whole at 320 and 1280 px, help and the tab bar there", async ({ page }) => {
  test.setTimeout(240_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet: the Plus pages can't be read there");
  const email = newEmail();
  try {
    const password = await accountAtSetup(page, email);
    for (const [route, saved] of [["", "en"], ["/de", "de"]] as const) {
      // German is offered: an earlier /de visit left NEXT_LOCALE=de, which would send the unprefixed route to /de.
      if (!route) await page.context().clearCookies({ name: "NEXT_LOCALE" });
      await setProfileLocale(email, password, saved);
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`${route}/app/insights`);
        await expect(page.getByTestId("insights-example")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByTestId("insights-example-help")).toBeVisible();
        const box = await page.evaluate(() => {
          const text = document.querySelector("[data-testid=insights-example-watermark] text")!.getBoundingClientRect();
          const area = document.querySelector("[data-testid=insights-example]")!.getBoundingClientRect();
          return { text: [text.left, text.top, text.right, text.bottom], area: [area.left, area.top, area.right, area.bottom] };
        });
        const [l, t, r, b] = box.text;
        const [al, at, ar, ab] = box.area;
        expect(l >= al - 0.5 && t >= at - 0.5 && r <= ar + 0.5 && b <= ab + 0.5, `${saved} at ${width} px: the whole word inside the example`).toBe(true);
        await page.getByTestId("insights-example-sample").click();
        await expect(page).toHaveURL(RegExp(`${route}/app/me/plus$`), { timeout: 15_000 });
      }
    }
    // Every range at 300 % on a 320 px phone: nothing scrolls sideways (the a11y sweep, #326: the
    // month's 30 bars with rem gaps were 113 px too wide). What sticks out is named.
    await setProfileLocale(email, password, "en");
    await page.setViewportSize({ width: 320, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48, fixed: 39 } });
    await page.goto("/app/insights");
    await expect(page.getByTestId("insights-example")).toBeVisible({ timeout: 15_000 });
    for (const range of ["week", "month", "3months", "year"]) {
      await page.getByTestId(`insights-example-range-${range}`).click();
      await expect(page.getByTestId(`insights-example-range-${range}`)).toHaveAttribute("aria-pressed", "true");
      const wide = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        sticksOut: [...document.querySelectorAll("main *")]
          .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5 && e.getBoundingClientRect().width > 1 && !e.classList.contains("sr-only"))
          .slice(0, 4)
          .map((e) => `${e.tagName.toLowerCase()}${e.getAttribute("data-testid") ? `[${e.getAttribute("data-testid")}]` : ""} ${Math.round(e.getBoundingClientRect().right)}`),
      }));
      expect.soft(wide, `${range} at 300 % on 320 px: nothing scrolls sideways`).toEqual({ overflow: 0, sticksOut: [] });
    }
    // The example strip at large text (UX, 20 Nov; the Web Tester: at 360 px / 200 %, de, its words had 16 px, one
    // letter a line, beside "Plus ansehen"): the words take at least 60 % of the strip, and no line is one letter.
    await setProfileLocale(email, password, "de");
    for (const [width, standard] of [[360, 32], [320, 48]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await cdp.send("Page.setFontSizes", { fontSizes: { standard, fixed: (13 * standard) / 16 } });
      await page.goto("/de/app/insights");
      await expect(page.getByTestId("insights-example-strip")).toBeVisible({ timeout: 15_000 });
      const strip = await page.evaluate(() => {
        const box = document.querySelector('[data-testid="insights-example-strip"]')!;
        const p = document.querySelector('[data-testid="insights-example-strip-text"]')!;
        const text = p.firstChild as Text;
        const lines = new Map<number, string>();
        for (let i = 0; i < text.length; i++) {
          const range = document.createRange();
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const rect = range.getClientRects()[0];
          if (rect) lines.set(Math.round(rect.top), (lines.get(Math.round(rect.top)) ?? "") + text.data[i]);
        }
        return { share: p.getBoundingClientRect().width / box.getBoundingClientRect().width, lines: [...lines.values()].map((l) => l.trim()) };
      });
      const at = `de at ${width} px, ${(standard / 16) * 100} %`;
      expect(strip.share, `${at}: the words' share of the strip`).toBeGreaterThanOrEqual(0.6);
      expect(strip.lines.filter((l) => l.replace(/[^\p{L}]/gu, "").length < 2), `${at}: no line of one letter (${JSON.stringify(strip.lines)})`).toEqual([]);
    }
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
  } finally {
    await cleanup(email);
  }
});

// Pictures for moments (035; #322): a real upload, in a real browser, against staging. A Plus account
// adds a JPEG carrying EXIF with a GPS marker to a moment: the canvas re-encode passes the server's
// metadata guard (a real Chromium JPEG carries an ICC profile segment), the tile shows, and the
// stored files have no APP1 segment and no GPS marker; the full picture is at most 2048 px.
test("pictures: a Plus moment takes a real JPEG with EXIF; the tile shows; the stored files carry no metadata", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "checked in Chromium");
  // 035 is on staging (decision 250): a configured staging without it is a failure, never a skip.
  expect(await picturesOnStaging(), "staging has 035 (picture_deletions readable by the service role)").toBe(true);
  test.setTimeout(120_000);
  const email = newEmail();
  try {
    const password = await accountAtSetup(page, email);
    await grantPlusTrial(email);
    const today = await journalToday(email, password);
    const moment = await seedMoment(email, password, today, "A walk by the sea.");
    // Any CSP violation on the way, recorded in the page (the Web Tester, #322: img-src blocked
    // every picture while the signed URLs served 200).
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    await page.goto(`/app/entries/${moment}`);
    await expect(page.getByTestId("entry-picture-add")).toBeVisible({ timeout: 15_000 });
    // A 2400 x 1800 JPEG with an EXIF segment carrying a GPS marker, spliced in after its start.
    const bytes = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 2400;
      canvas.height = 1800;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#3a7bd5";
      ctx.fillRect(0, 0, 2400, 1800);
      ctx.fillStyle = "#f2c66d";
      ctx.fillRect(0, 600, 2400, 600);
      const jpeg = new Uint8Array(await (await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/jpeg", 0.9))).arrayBuffer());
      const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
      const data = [...text("Exif"), 0, 0, ...text("GPSMOODBOW 51.5074N 0.1278W")];
      const len = data.length + 2;
      return [...jpeg.slice(0, 2), 0xff, 0xe1, len >> 8, len & 0xff, ...data, ...jpeg.slice(2)];
    });
    await page.getByTestId("entry-picture-input").setInputFiles({ name: "walk.jpg", mimeType: "image/jpeg", buffer: Buffer.from(bytes) });
    await expect(page.getByTestId("entry-picture")).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId("entry-picture-error")).toHaveCount(0);
    // The picture really renders: the tile's image and the full view decode (naturalWidth > 0).
    const decoded = (selector: string) => page.locator(selector).first().evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0));
    await expect.poll(() => decoded('[data-testid="entry-picture-open"] img'), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.getByTestId("entry-picture-open").first().click();
    await expect.poll(() => decoded('[data-testid="entry-picture-full"]'), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.getByTestId("entry-picture-close").click();
    const files = await pictureFiles(email);
    expect(files.map((f) => (f.name.endsWith("_t.jpg") ? "thumb" : "full")).sort()).toEqual(["full", "thumb"]);
    for (const f of files) {
      let app1 = false;
      for (let i = 2; i + 3 < f.bytes.length; ) {
        if (f.bytes[i] !== 0xff) break;
        const m = f.bytes[i + 1];
        if (m === 0xda) break;
        if (m === 0xe1) app1 = true;
        i += 2 + f.bytes.readUInt16BE(i + 2);
      }
      expect(app1, `${f.name.endsWith("_t.jpg") ? "thumb" : "full"}: no APP1`).toBe(false);
      expect(f.bytes.includes(Buffer.from("GPSMOODBOW")), "no GPS marker").toBe(false);
    }
    // After a reload the picture is still there (from its signed URL), and still renders.
    await page.reload();
    await expect(page.getByTestId("entry-picture")).toHaveCount(1, { timeout: 15_000 });
    await expect.poll(() => decoded('[data-testid="entry-picture-open"] img'), { timeout: 15_000 }).toBeGreaterThan(0);
    // The export: a zip with the data file and this picture's bytes (fetched through fresh signed
    // URLs, which the CSP's connect-src must allow).
    await page.goto("/app/me");
    await page.getByTestId("me-export").click();
    await expect(page.getByTestId("me-export-zip")).toBeVisible({ timeout: 30_000 });
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("me-export-zip").click()]);
    const zip = await readFile((await download.path())!);
    const names: string[] = [];
    for (let i = 0; i + 46 < zip.length; i++) if (zip.readUInt32LE(i) === 0x02014b50) names.push(zip.subarray(i + 46, i + 46 + zip.readUInt16LE(i + 28)).toString("utf8"));
    const picture = names.find((n) => n.startsWith(`pictures/${moment}/`) && n.endsWith(".jpg"));
    expect(picture, `the zip holds the picture (${names.join(", ")})`).toBeTruthy();
    const full = files.find((f) => !f.name.endsWith("_t.jpg"))!;
    expect(zip.includes(full.bytes.subarray(0, 64)), "the zip holds the picture's own bytes").toBe(true);
    // And nothing was blocked by the CSP anywhere on the way.
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
    // Timeline's strip at 300 % on a 320 px phone: it shows, and nothing scrolls sideways (UX, #322:
    // rem-sized thumbnails grew to 192 px each).
    await page.setViewportSize({ width: 320, height: 800 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48, fixed: 39 } });
    await page.goto("/app/timeline");
    await expect(page.getByTestId("timeline-pictures").first()).toBeVisible({ timeout: 15_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "Timeline with pictures at 300 %: no sideways scroll").toBeLessThanOrEqual(0);
    // The entry's tile at 300 % on 320 px: the ✕ (44 px) never covers the whole open button
    // (the a11y sweep, #326: a rem ✕ grew past a 60 px tile, axe target-size). A clear 24 px
    // square in the tile's bottom-left quadrant belongs to the open button, and nothing scrolls sideways.
    await page.goto(`/app/entries/${moment}`);
    await expect(page.getByTestId("entry-picture")).toHaveCount(1, { timeout: 15_000 });
    // elementFromPoint sees only the viewport: at 300 % the tile is below the fold, so centre it first.
    await page.getByTestId("entry-picture-open").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
    const tile = await page.evaluate(() => {
      const open = document.querySelector('[data-testid="entry-picture-open"]')!.getBoundingClientRect();
      // The middle of the bottom-left quadrant: clear of the ✕ (top right) and of the tile's rounded
      // corner, which hit-testing clips (the first probe at 12 px in landed on the corner's curve).
      const x = open.left + open.width / 4;
      const y = open.bottom - open.height / 4;
      const corners = [
        [x - 11, y - 11],
        [x + 11, y - 11],
        [x - 11, y + 11],
        [x + 11, y + 11],
        [x, y],
      ];
      const hits = corners.map(([px, py]) => {
        const el = document.elementFromPoint(px, py);
        // Each miss named in full: tag, test id and classes (the Reviewer, #322).
        return el?.closest('[data-testid="entry-picture-open"]') ? "open" : el ? `${el.tagName.toLowerCase()}${el.getAttribute("data-testid") ? `[${el.getAttribute("data-testid")}]` : ""}.${(el.getAttribute("class") ?? "").trim().split(/\s+/).join(".")} @${Math.round(px)},${Math.round(py)}` : `none @${Math.round(px)},${Math.round(py)}`;
      });
      const clear = hits.every((h) => h === "open");
      const where = { open: [Math.round(open.left), Math.round(open.top), Math.round(open.width), Math.round(open.height)], viewport: [window.innerWidth, window.innerHeight], hits };
      const remove = document.querySelector('[data-testid="entry-picture-remove"]')!.getBoundingClientRect();
      return { where, clear, remove: [Math.round(remove.width), Math.round(remove.height)], overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    console.log(`entry tile at 300 %: ${JSON.stringify(tile)}`);
    expect(tile, "the entry's tile at 300 %: a clear 24 px square to open it, the ✕ 44 px, no sideways scroll").toEqual({ where: tile.where, clear: true, remove: [44, 44], overflow: 0 });
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
  } finally {
    await cleanup(email);
  }
});

// Me's own picture (Vitor, 14 Nov; board 6b): this browser only, and no metadata survives. A JPEG
// carrying EXIF (with a GPS-like marker) goes in; what IndexedDB keeps is a fresh JPEG with no APP1
// EXIF segment and no marker, the centre 16:10 at most 1200 × 750; Remove picture empties it.
test("Me's picture: kept in this browser, re-encoded without EXIF, 16:10; Remove brings the rainbow back", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "createImageBitmap and IndexedDB reads, checked in Chromium");
  const email = newEmail();
  try {
    await accountAtSetup(page, email);
    await page.goto("/app/me");
    await expect(page.getByTestId("me-picture-choose")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("me-picture-choose")).toHaveAccessibleName(messages.me.pictureChoose);
    // A 900 × 1600 photo as a JPEG, with an EXIF segment spliced in after its start marker.
    const bytes = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 900;
      canvas.height = 1600;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#3a7bd5";
      ctx.fillRect(0, 0, 900, 1600);
      ctx.fillStyle = "#f2c66d";
      ctx.fillRect(0, 700, 900, 200);
      const jpeg = new Uint8Array(await (await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/jpeg", 0.9))).arrayBuffer());
      const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
      const data = [...text("Exif"), 0, 0, ...text("GPSMOODBOW 51.5074N 0.1278W")];
      const len = data.length + 2;
      const app1 = [0xff, 0xe1, len >> 8, len & 0xff, ...data];
      return [...jpeg.slice(0, 2), ...app1, ...jpeg.slice(2)];
    });
    const file = Buffer.from(bytes);
    expect(file.includes(Buffer.from("Exif"))).toBe(true);
    await page.getByTestId("me-picture-input").setInputFiles({ name: "walk.jpg", mimeType: "image/jpeg", buffer: file });
    await expect(page.getByTestId("me-picture-img")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("me-picture-remove")).toBeVisible();
    const kept = await page.evaluate(
      () =>
        new Promise<{ count: number; type: string; exif: boolean; marker: boolean; width: number; height: number } | null>((done) => {
          const req = indexedDB.open("moodbow-me");
          req.onsuccess = () => {
            const all = req.result.transaction("pictures").objectStore("pictures").getAll();
            all.onsuccess = async () => {
              const blobs = all.result as Blob[];
              if (blobs.length === 0) return done(null);
              const b = new Uint8Array(await blobs[0].arrayBuffer());
              let exif = false;
              for (let i = 0; i + 8 < b.length; i++) if (b[i] === 0xff && b[i + 1] === 0xe1 && String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === "Exif") exif = true;
              const marker = new TextDecoder("latin1").decode(b).includes("GPSMOODBOW");
              const bitmap = await createImageBitmap(blobs[0]);
              done({ count: blobs.length, type: blobs[0].type, exif, marker, width: bitmap.width, height: bitmap.height });
            };
          };
          req.onerror = () => done(null);
        }),
    );
    expect(kept).toEqual({ count: 1, type: "image/jpeg", exif: false, marker: false, width: 900, height: 563 });
    // Still there after a reload (this browser keeps it).
    await page.reload();
    await expect(page.getByTestId("me-picture-img")).toBeVisible({ timeout: 15_000 });
    // Remove: the rainbow, and nothing kept.
    await page.getByTestId("me-picture-remove").click();
    await expect(page.getByTestId("me-picture-img")).toHaveCount(0);
    const left = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          const req = indexedDB.open("moodbow-me");
          req.onsuccess = () => {
            const c = req.result.transaction("pictures").objectStore("pictures").count();
            c.onsuccess = () => done(c.result);
          };
        }),
    );
    expect(left).toBe(0);
  } finally {
    await cleanup(email);
  }
});


// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on Today's check-in with tags, at
// 320 and 1280 px, in en and pt-BR (the longest). axe can't hear a screen reader: the rows stand.
test("axe: Today's check-in with tags, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Signing in lands on Today now (Setup is later, #314).
    await expect(page).toHaveURL(RegExp("/app$"), { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Today with tags (${saved})`, async () => {
        await page.goto(`${route}/app`);
        await expect(page.getByTestId("checkin-card")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// What lifts me (1.3 part 2), inside More patterns with Plus: seeded check-ins and tags, a tag that
// lifts the mood shown with both averages, a substances tag never shown; the help beside its title;
// at 320 px, 100 and 300 %, inside the width; axe at 320 and 1280 px, en and pt-BR.
test("What lifts me: shown with Plus, an excluded tag never, at large text, and axe", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.skip(!(await plusOnStaging()), "Plus (030) isn't on staging yet");
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Signing in lands on Today now (Setup is later, #314).
    await expect(page).toHaveURL(RegExp("/app$"), { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    // 25 days, ending yesterday: "Walk" on 6 at 5, "Wine" on 6 at 5 (on the list), 13 others at 3.
    const today = await journalToday(email, password);
    const start = new Date(`${today}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - 25);
    const first = start.toISOString().slice(0, 10);
    const plan = Array.from({ length: 25 }, (_, offset) => ({ offset, tag: offset < 6 ? "Walk" : offset < 12 ? "Wine" : null }));
    await seedCheckIns(email, password, first, plan.map(({ offset, tag }) => ({ offset, mood: tag ? 5 : 3 })));
    test.skip(!(await seedTags(email, password, first, plan.filter((p) => p.tag).map(({ offset, tag }) => ({ offset, tags: [tag!] })))), "tags (029) aren't on staging yet");
    await grantPlusTrial(email);
    await page.setViewportSize({ width: 320, height: 640 });
    for (const percent of [100, 300]) {
      const where = `${percent} %`;
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
      await page.goto("/app/insights?range=year");
      const lifts = page.getByTestId("insights-lifts");
      await expect(lifts, where).toBeVisible({ timeout: 15_000 });
      await expect(lifts, where).toContainText(messages.plus.liftsTitle);
      await expect(page.getByTestId("insights-lift"), where).toHaveCount(1);
      await expect(page.getByTestId("insights-lift"), where).toContainText("Walk");
      await expect(lifts, `${where}: the list's tag never shown`).not.toContainText("Wine");
      await expect(page.getByTestId("insights-lifts-footer"), where).toHaveText(messages.plus.liftsFooter);
      // No help control of its own any more (audit batch H): the page's lifebuoy is by the title.
      await expect(page.getByTestId("lifts-get-help"), where).toHaveCount(0);
      for (const testId of ["insights-lift"]) {
        await page.getByTestId(testId).scrollIntoViewIfNeeded();
        const box = (await page.getByTestId(testId).boundingBox())!;
        console.log(`What lifts me ${where}: ${testId} ${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}×${Math.round(box.height)} px`);
        expect(box.x + box.width, `${where}: ${testId} inside the width`).toBeLessThanOrEqual(320.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: no sideways scroll`).toBeLessThanOrEqual(320);
    }
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `What lifts me (${saved})`, async () => {
        await page.goto(`${route}/app/insights?range=year`);
        await expect(page.getByTestId("insights-lifts")).toBeVisible({ timeout: 15_000 });
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Breathing's Stop fell below the card at 320 px and 300 % (Web Tester, #265): it's in view the
// whole minute, at the normal size and at large text, with the circle's words still readable.
test("large text, set in the browser: breathing's Stop stays in view on a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(120_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    for (const percent of [100, 300]) {
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
      // The list may not be readable yet on staging: breathing is offered either way (UX).
      await page.goto("/app/me/toolbox");
      await page.getByTestId("toolbox-breathe").click();
      const stop = page.getByTestId("breathing-stop");
      for (const moment of ["opening", "breathing out"]) {
        if (moment === "breathing out") await expect(page.getByTestId("breathing-phase")).toHaveText(messages.toolbox.breatheOut, { timeout: 8_000 });
        const box = (await stop.boundingBox())!;
        expect(box.y, `${percent} %, ${moment}: Stop's top in the window`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${percent} %, ${moment}: Stop's bottom in the window`).toBeLessThanOrEqual(640);
        expect(box.x + box.width, `${percent} %, ${moment}: Stop inside the width`).toBeLessThanOrEqual(320);
      }
      await stop.click();
      await expect(page.getByTestId("breathing")).toHaveCount(0);
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on the toolbox and breathing, at
// 320 and 1280 px, in en and pt-BR (the longest). axe can't hear a screen reader: the rows stand.
test("axe: the toolbox and breathing, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `toolbox (${saved})`, async () => {
        await page.goto(`${route}/app/me/toolbox`);
        await expect(page.getByTestId("toolbox-get-help")).toBeVisible();
      });
      await axeAtWidths(page, `breathing (${saved})`, async () => {
        await page.goto(`${route}/app/me/toolbox`);
        await expect(page.getByTestId("toolbox-get-help")).toBeVisible();
          await page.getByTestId("toolbox-breathe").click();
          await expect(page.getByTestId("breathing-stop")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// The safety plan's help was below the first view at 320 px and 300 % (Web Tester, #266): it's
// beside Back now, above the title, in every language; checked in en and pt-BR, the longest.
test("large text, set in the browser: the safety plan's help is in the first view on a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(120_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      for (const percent of [100, 300]) {
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
        await page.goto(`${route}/app/me/safety-plan`);
        const help = page.getByTestId("plan-get-help");
        await expect(help, `${saved} at ${percent} %`).toBeVisible();
        const box = (await help.boundingBox())!;
        expect(box.y, `${saved} at ${percent} %: help's top in the first view`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${saved} at ${percent} %: help's bottom in the first view`).toBeLessThanOrEqual(640);
        expect(box.x + box.width, `${saved} at ${percent} %: help inside the width`).toBeLessThanOrEqual(320.5);
        // Back keeps its name, as an icon alone, and a full target.
        const back = (await page.getByTestId("nav-back").boundingBox())!;
        expect(Math.min(back.width, back.height), `${saved} at ${percent} %: Back's target`).toBeGreaterThanOrEqual(44);
      }
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on the safety plan, at
// 320 and 1280 px, in en and pt-BR (the longest). axe can't hear a screen reader: the rows stand.
test("axe: the safety plan, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `safety plan (${saved})`, async () => {
        await page.goto(`${route}/app/me/safety-plan`);
        await expect(page.getByTestId("plan-get-help")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// For my appointment's title at 320 px and 300 % (Web Tester, #268): at most 36 px on a phone
// (decision 231), each word on one line, inside the width, and the summary's start not pushed far
// down; in en and the languages with the longest title.
test("large text, set in the browser: the appointment summary's title keeps its words whole on a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(120_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  // A line may break after a hyphen ("rendez-" / "vous", as French does at any
  // size), never inside a part. Thai has no spaces: Chromium breaks it between
  // dictionary words (ICU), so its words are Intl.Segmenter's.
  const splitWords = (el: Element) => {
    if (!el.isConnected) return null;
    const text = el.firstChild!;
    const data = text.textContent ?? "";
    const words = document.documentElement.lang === "th"
      ? [...new Intl.Segmenter("th", { granularity: "word" }).segment(data)].filter((s) => s.isWordLike).map((s) => Object.assign([s.segment], { index: s.index }))
      : [...data.matchAll(/[^\s-]+-?/g)];
    return words
      .filter((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1;
      })
      .map((word) => word[0]);
  };
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    for (const [route, saved] of [["", "en"], ["/fr", "fr"], ["/es", "es"], ["/pt-br", "pt"], ["/de", "de"], ["/th", "th"], ["/vi", "vi"], ["/id", "id"]] as const) {
      await setProfileLocale(email, password, saved);
      for (const percent of [100, 300]) {
        const where = `${saved} at ${percent} %`;
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
        await page.goto(`${route}/app/me/appointment`);
        const title = page.getByTestId("appointment-title");
        await expect(title, where).toBeVisible();
        const size = await title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(size, `${where}: the title's size`).toBeLessThanOrEqual(36.5);
        expect(await title.evaluate(splitWords), `${where}: no word split across lines`).toEqual([]);
        const box = (await title.boundingBox())!;
        expect(box.x + box.width, `${where}: the title inside the width`).toBeLessThanOrEqual(320.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: no sideways scroll`).toBeLessThanOrEqual(320);
      }
    }
  } finally {
    await cleanup(email);
  }
});

// UX's rule (11 Nov): every page with journal content has Get help now first, beside Back (the
// Web Tester found the appointment page without it, #268). The toolbox and appointment
// pages, in en and pt-BR (the longest), at 320 px, 100 % and 300 %: help in the first view, inside
// the width, above the page's title.
test("large text, set in the browser: the 1.2 pages' help is in the first view on a 320 px phone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(180_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    const pages = [
      ["toolbox", "toolbox-get-help", "toolbox-title"],
      ["appointment", "appointment-get-help", "appointment-title"],
    ] as const;
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      for (const percent of [100, 300]) {
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
        for (const [path, helpId, titleId] of pages) {
          const where = `${path}, ${saved} at ${percent} %`;
          await page.goto(`${route}/app/me/${path}`);
          const help = page.getByTestId(helpId);
          await expect(help, where).toBeVisible();
          const box = (await help.boundingBox())!;
          expect(box.y, `${where}: help's top in the first view`).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height, `${where}: help's bottom in the first view`).toBeLessThanOrEqual(640);
          expect(box.x + box.width, `${where}: help inside the width`).toBeLessThanOrEqual(320.5);
          const title = (await page.getByTestId(titleId).boundingBox())!;
          expect(box.y, `${where}: help above the title`).toBeLessThan(title.y);
        }
      }
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on the appointment summary, at
// 320 and 1280 px, in en and pt-BR (the longest). axe can't hear a screen reader: the rows stand.
test("axe: the appointment summary, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `appointment summary (${saved})`, async () => {
        await page.goto(`${route}/app/me/appointment`);
        await expect(page.getByTestId("appointment-get-help")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Grounding (1.3, specs/1.3-grounding-and-good-things.md): 5-4-3-2-1, Body scan and Name it, at
// 320 px and 300 %: Back and the quiet help on top, and each screen's own way on (Next, Stop, a
// mood) in the first view, nothing sideways; then axe on each, the close too, at 320 and 1280 px.
test("grounding: the three at large text on a 320 px phone, help on every screen, and axe", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  const inView = async (testId: string, where: string) => {
    const box = (await page.getByTestId(testId).boundingBox())!;
    console.log(`grounding ${where}: ${testId} ${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}×${Math.round(box.height)} px`);
    // The top edge too: the close once scrolled the help above the window (y −134) unnoticed.
    expect(box.y, `${where}: ${testId}'s top in the window`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `${where}: ${testId} in the first view`).toBeLessThanOrEqual(640);
    expect(box.x + box.width, `${where}: ${testId} inside the width`).toBeLessThanOrEqual(320.5);
  };
  // Each screen takes taps once its scripts run (useUntilLoaded; a tap before then is lost, #296).
  const loaded = () => expect(page.locator("[data-until-loaded]")).toHaveCount(0, { timeout: 15_000 });
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    for (const percent of [100, 300]) {
      const where = (s: string) => `${s} at ${percent} %`;
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
      await page.goto("/app/me/toolbox");
      await expect(page.getByTestId("grounding-links")).toBeVisible();
      await page.getByTestId("toolbox-senses").click();
      await expect(page.getByTestId("senses-step")).toHaveText(messages.toolbox.senses5);
      await loaded();
      await inView("grounding-get-help", where("5-4-3-2-1"));
      await inView("senses-next", where("5-4-3-2-1"));
      // Help in view on every step, the close too (UX 14 Nov: steps 3 to 5 once scrolled it off).
      for (let i = 0; i < 5; i++) {
        await page.getByTestId("senses-next").click();
        if (i < 4) await expect(page.getByTestId("senses-step")).toHaveAttribute("data-step", String(i + 2));
        if (i < 4) await inView("grounding-get-help", where(`5-4-3-2-1 step ${i + 2}`));
      }
      await expect(page.getByTestId("senses-end")).toHaveText(messages.toolbox.groundingEnd);
      await inView("grounding-get-help", where("the close"));
      await inView("grounding-done", where("the close"));

      await page.goto("/app/me/toolbox/body-scan");
      await expect(page.getByTestId("body-scan-step")).toHaveText(messages.toolbox.bodyScan1);
      await loaded();
      await inView("grounding-get-help", where("Body scan"));
      await inView("body-scan-stop", where("Body scan"));
      await inView("body-scan-pause", where("Body scan"));

      await page.goto("/app/me/toolbox/name-it");
      // A new account has no check-ins: the whole fixed list (Ruling 2).
      await expect(page.locator('[data-testid^="name-it-"][aria-pressed]')).toHaveCount(5);
      await loaded();
      await inView("grounding-get-help", where("Name it"));
      await inView("name-it-1", where("Name it"));
      await page.getByTestId("name-it-3").click();
      await expect(page.getByTestId("name-it-thanks")).toHaveText(messages.toolbox.nameItThanks);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), where("Name it: no sideways scroll")).toBeLessThanOrEqual(320);
    }
    // The help is Me's card, from any of them.
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
    await page.goto("/app/me/toolbox/body-scan");
    await loaded();
    await page.getByTestId("grounding-get-help").click();
    await expect(page.getByTestId("safety-card")).toContainText(messages.safety.safetyBodyNeutral);
    await page.getByTestId("safety-close").click();
    await expect(page.getByTestId("safety-card")).toHaveCount(0);

    // No serious or critical axe violation (UX, 2026-11-12), en and pt-BR (the longest).
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      for (const exercise of ["5-4-3-2-1", "body-scan", "name-it"]) {
        await axeAtWidths(page, `grounding ${exercise} (${saved})`, async () => {
          await page.goto(`${route}/app/me/toolbox/${exercise}`);
          await expect(page.getByTestId("grounding-get-help")).toBeVisible();
        });
      }
      await axeAtWidths(page, `grounding close (${saved})`, async () => {
        await page.goto(`${route}/app/me/toolbox/5-4-3-2-1`);
        await loaded();
        for (let i = 0; i < 5; i++) await page.getByTestId("senses-next").click();
        await expect(page.getByTestId("senses-end")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Three good things (1.3, Rulings 3 and 9): from Write, three fields at 320 px, 100 and 300 %,
// with Save and the first field in the first view; it saves one ordinary entry for today through
// the normal save, which Today then lists; axe on the screen at 320 and 1280 px, en and pt-BR.
test("Three good things: large text on a 320 px phone, one ordinary entry on Today, and axe", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  const loaded = () => expect(page.locator("[data-until-loaded]")).toHaveCount(0, { timeout: 15_000 });
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });
    for (const percent of [100, 300]) {
      const where = `${percent} %`;
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
      await page.goto("/app/write");
      await page.getByTestId("write-good-things").click();
      await expect(page.getByTestId("good-things-title")).toHaveText(messages.entry.goodThingsTitle);
      await loaded();
      for (const testId of ["entry-save-top", "good-things-1"]) {
        const box = (await page.getByTestId(testId).boundingBox())!;
        console.log(`Three good things ${where}: ${testId} ${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}×${Math.round(box.height)} px`);
        expect(box.y + box.height, `${where}: ${testId} in the first view`).toBeLessThanOrEqual(640);
        expect(box.x + box.width, `${where}: ${testId} inside the width`).toBeLessThanOrEqual(320.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: no sideways scroll`).toBeLessThanOrEqual(320);
    }
    // One line left empty on purpose: any can be.
    await page.getByTestId("good-things-1").fill("Tea with a friend");
    await page.getByTestId("good-things-3").fill("The rain stopped");
    await page.getByTestId("entry-save-top").click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    // Today lists it as any entry: one preview, starting with the heading.
    await expect(page.locator('[data-testid^="today-entry-"]')).toHaveCount(1);
    await expect(page.locator('[data-testid^="today-entry-"]').first()).toContainText(messages.entry.goodThingsTitle);

    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `Three good things (${saved})`, async () => {
        await page.goto(`${route}/app/write/good-things`);
        await expect(page.getByTestId("good-things-1")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Automated accessibility (UX, 2026-11-12): no serious or critical axe violation on letters to future me, at
// 320 and 1280 px, in en and pt-BR (the longest). axe can't hear a screen reader: the rows stand.
test("axe: letters to future me, at 320 and 1280 px", async ({ page }) => {
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    for (const [route, saved] of [["", "en"], ["/pt-br", "pt"], ["/de", "de"]] as const) {
      await setProfileLocale(email, password, saved);
      await axeAtWidths(page, `letters (${saved})`, async () => {
        await page.goto(`${route}/app/me/letters`);
        await expect(page.getByTestId("letters-get-help")).toBeVisible();
      });
    }
  } finally {
    await cleanup(email);
  }
});

// Help everywhere (audit batch H, the Reviewer): Insights with Plus has the lifebuoy by its title on
// every range, the screen's one help control, in the first view at 320 px / 300 %, nothing sideways.
test("help everywhere: Insights with Plus, every range, one lifebuoy in the first view at 300 % that opens the help card", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(180_000);
  expect(await plusOnStaging(), "staging has 028's entitlements").toBe(true);
  const email = newEmail();
  try {
    await accountAtSetup(page, email);
    await grantPlusTrial(email);
    await page.setViewportSize({ width: 320, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48, fixed: 39 } });
    const help = page.getByRole("link", { name: messages.me.meGetHelpNow });
    for (const range of ["week", "month", "3months", "year", "all"]) {
      await page.goto(`/app/insights?range=${range}`);
      await expect(page.getByTestId("insights-help"), range).toBeVisible({ timeout: 15_000 });
      const box = await page.getByTestId("insights-help").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { inFirstView: r.top >= 0 && r.bottom <= window.innerHeight + 0.5 && r.right <= window.innerWidth + 0.5, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      expect(box, `${range}: the lifebuoy in the first view, nothing sideways`).toEqual({ inFirstView: true, overflow: 0 });
      await expect(help, `${range}: exactly one help control`).toHaveCount(1);
      await help.click();
      await expect(page.getByTestId("safety-card"), range).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
  } finally {
    await cleanup(email);
  }
});

// Help everywhere (audit batch H, UX and the Reviewer, 14 Nov): wherever someone writes their own
// words or reads back their days, exactly one help control, and it opens the help card.
// At 320 px with text at 300 % (the Reviewer): Back and the lifebuoy share a row, so each must stay
// in the first view with nothing sideways.
test("help everywhere: writing, Three good things, a day and the Timeline each have one lifebuoy in the first view at 300 %, opening the help card", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(150_000);
  const email = newEmail();
  try {
    const password = await accountAtSetup(page, email);
    // Setup first where this base still asks for it (before #314's fewer taps): the journal's
    // pages send a new account there until it's done.
    await page.goto("/setup");
    const atSetup = await page
      .getByTestId("setup-done")
      .waitFor({ state: "visible", timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    if (atSetup) {
      await page.getByTestId("setup-done").click();
      await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    }
    const today = await journalToday(email, password);
    await page.setViewportSize({ width: 320, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 48, fixed: 39 } });
    const help = page.getByRole("link", { name: messages.me.meGetHelpNow });
    for (const [path, testId] of [
      ["/app/write", "editor-help"],
      ["/app/write/good-things", "editor-help"],
      [`/app/timeline/${today}`, "day-help"],
      ["/app/timeline", "timeline-help"],
    ]) {
      await page.goto(path);
      await expect(page.getByTestId(testId), path).toBeVisible({ timeout: 15_000 });
      const box = await page.getByTestId(testId).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { inFirstView: r.top >= 0 && r.bottom <= window.innerHeight + 0.5 && r.right <= window.innerWidth + 0.5, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      expect(box, `${path}: the lifebuoy in the first view, nothing sideways`).toEqual({ inFirstView: true, overflow: 0 });
      await expect(help, `${path}: exactly one help control`).toHaveCount(1);
      await help.click();
      await expect(page.getByTestId("safety-card"), path).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("safety-card"), path).toHaveCount(0);
    }
    // Every Timeline view keeps the lifebuoy (audit B): the empty list (a new account) is above;
    // then the calendar, the list again and search, where they're on.
    await page.goto("/app/timeline");
    await expect(page.getByTestId("timeline-empty").first()).toBeVisible({ timeout: 15_000 });
    const views: string[] = ["empty list"];
    for (const v of ["calendar", "list"]) {
      if ((await page.getByTestId(`timeline-view-${v}`).count()) === 0) continue;
      await page.getByTestId(`timeline-view-${v}`).click();
      await expect(page.getByTestId("timeline-help"), v).toBeVisible();
      await expect(help, `${v}: exactly one help control`).toHaveCount(1);
      views.push(v);
    }
    if ((await page.getByTestId("timeline-search-open").count()) > 0) {
      await page.getByTestId("timeline-search-open").click();
      await expect(page.getByTestId("timeline-search-input")).toBeVisible();
      await expect(page.getByTestId("timeline-help"), "search").toBeVisible();
      await expect(help, "search: exactly one help control").toHaveCount(1);
      views.push("search");
    }
    console.log(`Timeline views with the lifebuoy: ${views.join(", ")}`);
  } finally {
    await cleanup(email);
  }
});

// Letter reminders at 390 px and at 320 px with text at 300 %, en and de (the Web Tester, audit D):
// no reminder label squeezed or clipped ("Am Tag selbst" was), the time, switch and × never on top
// of it, nothing sideways.
test("letter reminders: labels whole at 390 and 320 px / 300 %, en and de, controls never over them", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(180_000);
  expect(await plusOnStaging(), "staging has 028's entitlements").toBe(true);
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (audit trial).
    await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await grantPlusTrial(email);
    const cdp = await page.context().newCDPSession(page);
    const check = () =>
      page.evaluate(() => {
        const labels = [...document.querySelectorAll('[data-testid="letter-reminder-label"] > span[aria-hidden="true"], [data-testid="letter-reminder-day-label"]')] as HTMLElement[];
        const clipped = labels.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().width < 40).map((el) => `${el.textContent} ${el.scrollWidth}/${el.clientWidth}`);
        // Each row's controls start below its label or to its right, never over it.
        const overlaps = [...document.querySelectorAll('[data-testid="letter-reminder"], [data-testid="letter-reminder-day"]')].filter((row) => {
          const label = (row.querySelector('[data-testid="letter-reminder-label"], [data-testid="letter-reminder-day-label"]') as HTMLElement).getBoundingClientRect();
          const time = (row.querySelector('input[type="time"]') as HTMLElement).getBoundingClientRect();
          const apart = time.left >= label.right - 0.5 || time.top >= label.bottom - 0.5;
          return !apart;
        }).length;
        // What sticks out past the right edge, named, so a failure says which part, with its text and what decides
        // whether its words may break (the Reviewer, #388/#389: it was "Monaten", 7 letters, under the 8-letter rule).
        const sticksOut = [...document.querySelectorAll("main *")]
          .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5 && e.getBoundingClientRect().width > 1 && !e.classList.contains("sr-only"))
          .slice(0, 4)
          .map((e) => {
            const s = getComputedStyle(e) as CSSStyleDeclaration & { hyphenateLimitChars?: string };
            const what = `"${(e.textContent ?? "").trim().slice(0, 30)}" hyphens ${s.hyphens} ${s.hyphenateLimitChars ?? ""}, white-space ${s.whiteSpace}, lang ${e.closest("[lang]")?.getAttribute("lang")}`;
            return `${e.tagName.toLowerCase()}${e.getAttribute("data-testid") ? `[${e.getAttribute("data-testid")}]` : ""} ${Math.round(e.getBoundingClientRect().right)} ${what}`;
          });
        return { clipped, overlaps, sticksOut, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
    for (const [route, saved] of [["", "en"], ["/de", "de"]] as const) {
      // German is offered: an earlier /de visit left NEXT_LOCALE=de, which would send the unprefixed route to /de.
      if (!route) await page.context().clearCookies({ name: "NEXT_LOCALE" });
      await setProfileLocale(email, password, saved);
      for (const [width, percent] of [[390, 100], [320, 300]] as const) {
        await page.setViewportSize({ width, height: 800 });
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
        await page.goto(`${route}/app/me/letters`);
        await expect(page.getByTestId("letter-reminders")).toBeVisible({ timeout: 15_000 });
        // One heads-up too, so a chosen day's label is checked as well.
        await page.getByTestId("letter-reminder-add").click();
        await expect(page.getByTestId("letter-reminder")).toHaveCount(1);
        const where = `${saved} at ${width} px / ${percent} %`;
        const result = await check();
        console.log(`letter reminders ${where}: ${JSON.stringify(result)}`);
        expect(result, `${where}: labels whole, controls apart, nothing sideways`).toEqual({ clipped: [], overlaps: 0, sticksOut: [], overflow: 0 });
      }
    }
    // The transparent select keeps a visible ring (UX): Tab back onto it from its time field.
    await page.getByTestId("letter-reminder-time").first().focus();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("letter-reminder-days").first()).toBeFocused();
    const ring = await page.getByTestId("letter-reminder-label").first().evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(ring, "the label shows the ring while its select has keyboard focus").toBe("solid");
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 16, fixed: 13 } });
  } finally {
    await cleanup(email);
  }
});

// Plus: more daily reminders against staging's 031 (specs/plus-more-reminders.md; the Reviewer's
// real run before CLEAN). Free: Add another time is the lock and opens the Plus sheet. With the
// free week (a trial row only CI's own users get): a time is stored and read back, a new main time
// within an hour removes it with the line once, and axe has nothing serious at 320 and 1280 px.
test("Plus more reminders on staging: locked when free; with Plus, saved, read back, and removed by a new main time", async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(!(await plusOnStaging()), "staging doesn't have 028's entitlements table yet");
  const email = newEmail();
  const password = newPassword();
  // The reminder section takes no input until the page's code runs (useUntilLoaded): wait for that
  // after every load, or a fill lands in the server's HTML and hydration puts the old value back
  // (the first real run, 12 Nov: 08:20 typed, 21:00 shown, nothing sent).
  const ready = () => expect(page.locator('section[aria-labelledby="me-reminder"]')).not.toHaveAttribute("data-until-loaded", "", { timeout: 15_000 });
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (release/1.3.0, as the audit trial did for 1.2).
    await expect(page).toHaveURL(RegExp("/app$"), { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });

    // Free: the lock, the sheet, nothing saved.
    await page.goto("/app/me");
    await ready();
    await expect(page.getByTestId("me-reminder-extra")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("me-reminder-extra-add")).toHaveCount(0);
    // The Plus sheet is retired since #315: the lock links to the Plus screen (release/1.3.0).
    await expect(page.getByTestId("me-reminder-extra-add-locked")).toHaveAttribute("href", "/app/me/plus");

    // With Plus: add 08:00 beside the main 21:00, saved by update_extra_reminders, read back by get_me.
    await grantPlusTrial(email);
    await page.goto("/app/me");
    await ready();
    await expect(page.getByTestId("me-reminder-time")).toHaveValue("21:00", { timeout: 15_000 });
    // Since #314 sign-in skips Setup, so the reminder starts off (the protective default) and its
    // time and extra times are disabled: turn it on here, as a person would in Me (release/1.3.0).
    const reminderOn = page.getByTestId("me-reminder-on");
    await expect(reminderOn).toHaveAttribute("aria-checked", "false");
    await reminderOn.click();
    await expect(reminderOn).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("me-reminder-time")).toBeEnabled({ timeout: 15_000 });
    await page.reload();
    await ready();
    await expect(page.getByTestId("me-reminder-on")).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
    await page.getByTestId("me-reminder-extra-add").click();
    const added = page.getByTestId("me-reminder-extra-new");
    await added.fill("08:00");
    await added.blur();
    await expect(page.getByTestId("me-reminder-extra-status")).toHaveText(messages.today.checkinSaved, { timeout: 15_000 });
    await page.reload();
    await ready();
    await expect(page.getByTestId("me-reminder-extra-time")).toHaveValue("08:00", { timeout: 15_000 });
    await axeAtWidths(page, "Me → Daily reminder, with a second time (Plus)", async () => {
      await page.goto("/app/me");
      await ready();
      await expect(page.getByTestId("me-reminder-extra-time")).toBeVisible({ timeout: 15_000 });
    });

    // Under an hour from another time: refused before sending, the stored list kept.
    await page.getByTestId("me-reminder-extra-add").click();
    const close = page.getByTestId("me-reminder-extra-new");
    await close.fill("08:30");
    await close.blur();
    await expect(page.getByTestId("me-reminder-extra-status")).toHaveText(messages.me.reminderTooClose);

    // A new main time within the hour of 08:00: the server drops it, and Me says so once.
    await page.goto("/app/me");
    await ready();
    const main = page.getByTestId("me-reminder-time");
    await expect(main).toHaveValue("21:00", { timeout: 15_000 });
    await main.fill("08:20");
    await main.blur();
    const removed = page.getByTestId("me-reminder-extra-removed");
    await expect(removed).toBeVisible({ timeout: 15_000 });
    await expect(removed.locator("li")).toHaveCount(1);
    await expect(removed).toContainText(messages.me.reminderExtraRemoved.split("{time}")[0].trim());
    await expect(page.getByTestId("me-reminder-extra-time")).toHaveCount(0);
    await page.reload();
    await ready();
    await expect(page.getByTestId("me-reminder-time")).toHaveValue("08:20", { timeout: 15_000 });
    await expect(page.getByTestId("me-reminder-extra-time")).toHaveCount(0);
    await expect(page.getByTestId("me-reminder-extra-removed")).toHaveCount(0);
  } finally {
    await cleanup(email);
  }
});

// Bo's switch is Me → AI, the only one (2.1), against the real database. Bo's row has none of its own, and someone
// who turned Bo off in an older app gets Bo back with AI. The function isn't there yet, so this stops at Me. The last
// part needs staging's global AI switch, which is off outside AI windows: Me → AI isn't shown then.
test("Me → AI is Bo's switch: Bo's row has none; turning AI on clears an older app's bo_off; off takes the journal switch", async ({ page }) => {
  const email = newEmail();
  const password = newPassword();
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await grantAiConsent(email, password);
    await turnBoOffInOlderApp(email, password);
    expect(await boOff(email, password)).toBe(true);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (release/1.3.0, as the audit trial did for 1.2).
    await expect(page).toHaveURL(RegExp("/app$"), { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.goto("/app/me");
    const row = page.getByTestId("me-bo");
    await expect(row).toBeVisible();
    await expect(row.getByTestId("me-bo-empty")).toBeVisible();
    await expect(row.getByRole("switch")).toHaveCount(0);

    if (await aiAvailable(email, password)) {
      const ai = page.getByTestId("me-ai-on");
      await expect(ai).not.toBeChecked();
      await expect(page.getByTestId("me-ai-off")).toContainText("Bo");
      await ai.click();
      await page.getByTestId("me-ai-sheet-turn-on").click();
      await expect(page.getByTestId("me-ai-bo-stop")).toBeVisible({ timeout: 15_000 });
      // Bo's row follows on the same page, with its journal switch, off, and the line that goes with it.
      await expect(page.getByTestId("me-bo-journal")).not.toBeChecked({ timeout: 15_000 });
      await expect(page.getByTestId("me-bo-journal-note")).toBeVisible();
      expect(await boOff(email, password)).toBe(false);
      await expect(ai).not.toHaveAttribute("aria-disabled", "true");
      await ai.click();
      await expect(page.getByTestId("me-bo-journal")).toHaveCount(0, { timeout: 15_000 });
      await expect(row).toBeVisible();
    } else {
      console.log("staging's AI switch is off: Me → AI isn't shown, so only the consent's side was checked");
      await grantAiConsent(email, password);
      expect(await boOff(email, password)).toBe(false);
    }
  } finally {
    await cleanup(email);
  }
});

// Bo's header must never cover a control, at the browser's own large text, on a phone. A
// click fails if something else would take it, so each control is clicked or tried for
// real. The function isn't on staging, so /api/bo is stubbed; the consent's yes is real.
test("Bo's screen at large text: the header covers nothing, and help is reachable", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  const cdp = await page.context().newCDPSession(page);
  let failNext = false;
  await page.route("**/api/bo", async (route) => {
    const { action } = route.request().postDataJSON() as { action: string };
    const reply = { status: "ok", reply: "A short reply, for the length of a line or two on a phone.", showHelp: false, openCard: false, conversationFull: false };
    const body = action === "status" ? { status: "ok", available: true, pictures: false, maxChars: 2000 } : failNext ? { status: "error", code: "bo_failed" } : reply;
    failNext = false;
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  try {
    await signedUpUnconfirmed(email, password);
    await confirmEmail(email);
    await page.goto("/sign-in");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("main form button[type=submit]").first().click();
    // Since #314 (fewer taps) sign-in lands on Today (release/1.3.0, as the audit trial did for 1.2).
    await expect(page).toHaveURL(RegExp("/app$"), { timeout: 20_000 });
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 });

    for (const percent of [100, 200, 300]) {
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
      await page.goto("/app/bo");
      await expect(page.getByTestId("bo-header")).toBeVisible();
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      // Not now, tried; then the real yes, the first time round.
      if (percent === 100) {
        await page.getByTestId("bo-consent-decline").click({ trial: true });
        await page.getByTestId("bo-consent-accept").click();
      }
      await expect(page.getByTestId("bo-text")).toBeVisible();

      // The box is in view on arriving, without anyone scrolling to it: a click would scroll.
      await page.goto("/app/bo");
      await expect(page.getByTestId("bo-send")).toBeInViewport({ ratio: 1 });
      // And nothing lies over it: in the viewport is also true under the row at the bottom.
      await expect
        .poll(() => page.getByTestId("bo-send").evaluate((b) => {
          const r = b.getBoundingClientRect();
          return [r.top + 4, (r.top + r.bottom) / 2, r.bottom - 4].every((y) => b.contains(document.elementFromPoint((r.left + r.right) / 2, y)));
        }), { message: `Send is clear on arriving, ${percent}%` })
        .toBe(true);

      // Enough of a conversation to scroll under the header.
      for (let n = 0; n < 6; n++) {
        await page.getByTestId("bo-text").fill(`Message ${n}`);
        await page.getByTestId("bo-send").click();
        await expect(page.getByTestId("bo-text")).toHaveValue("");
      }
      // Try again, and a report high up the conversation, and Send.
      failNext = true;
      await page.getByTestId("bo-text").fill("One that fails");
      await page.getByTestId("bo-send").click();
      // The line about it, and Try again, without scrolling to them.
      await expect(page.getByTestId("bo-retry")).toBeInViewport({ ratio: 1 });
      await page.getByTestId("bo-retry").click();
      await expect(page.getByTestId("bo-text")).toHaveValue("");
      await page.getByTestId("bo-report").first().click({ trial: true });
      await page.getByTestId("bo-text").fill("Another");
      await page.getByTestId("bo-send").click({ trial: true });

      // The line and help are on screen wherever the conversation has got to, at the top, half way
      // and at the end, whichever holds them at this size: it's the only line that says Bo is an AI.
      for (const position of ["top", "middle", "end"]) {
        await page.evaluate((to) => window.scrollTo(0, { top: 0, middle: document.documentElement.scrollHeight / 2, end: document.documentElement.scrollHeight }[to]!), position);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const pinnedHere = (await page.getByTestId("bo-header").getAttribute("data-pinned")) !== null;
        const line = pinnedHere ? page.getByRole("heading", { level: 1 }) : page.getByTestId("bo-end-line");
        const atHand = page.getByTestId(pinnedHere ? "bo-get-help" : "bo-get-help-end");
        await expect(line, `the line, ${position}, ${percent}%`).toBeInViewport({ ratio: 1 });
        await expect(atHand, `help, ${position}, ${percent}%`).toBeInViewport({ ratio: 1 });
      }

      // A long message scrolls inside the box, which stays at most 160 px tall at any size.
      await page.getByTestId("bo-text").fill(Array.from({ length: 60 }, () => "a few more words").join(" "));
      const box = await page.getByTestId("bo-text").evaluate((b) => ({ height: b.getBoundingClientRect().height, scrolls: b.scrollHeight > b.clientHeight, resize: getComputedStyle(b).resize }));
      expect(box.height, `the box at ${percent}%`).toBeLessThanOrEqual(160);
      expect(box.scrolls, `the box scrolls at ${percent}%`).toBe(true);
      expect(box.resize, "the box can't be dragged taller").toBe("none");
      await page.getByTestId("bo-text").fill("");

      // Help, from wherever the conversation has got to.
      const pinned = (await page.getByTestId("bo-header").getAttribute("data-pinned")) !== null;
      // Pinned at the normal size; on this phone, not at large text.
      expect(pinned, `pinned at ${percent}%`).toBe(percent === 100);
      const help = page.getByTestId(pinned ? "bo-get-help" : "bo-get-help-end");
      await help.click();
      await expect(page.getByTestId("safety-card")).toBeVisible();
      await page.getByTestId("safety-close").click();
      console.log(`Bo's header at ${percent}%: ${pinned ? "pinned" : "scrolls away"}`);
    }
  } finally {
    await cleanup(email);
  }
});

// Bo's screen on a phone with its keyboard up. No browser here has one, so its one sign is made: a touch screen whose
// visible part (`see`) shrinks to 300 px while the box has focus. Signed in, with Bo agreed to, at 320 × 640.
async function phoneWithKeyboard(page: Page, email: string, password: string, locale: "en" | "de" = "en") {
  const route = locale === "en" ? "" : `/${locale}`;
  const cdp = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q === "(pointer: coarse)" ? real("all") : real(q));
    const seen = { offsetTop: 0, height: 640 };
    const vv = Object.defineProperties(new EventTarget(), {
      offsetLeft: { get: () => 0 }, offsetTop: { get: () => seen.offsetTop }, width: { get: () => document.documentElement.clientWidth }, height: { get: () => seen.height }, scale: { get: () => 1 },
    });
    Object.defineProperty(window, "visualViewport", { get: () => vv });
    Object.assign(window, {
      see: (offsetTop: number, height: number) => {
        Object.assign(seen, { offsetTop, height });
        vv.dispatchEvent(new Event("resize"));
        vv.dispatchEvent(new Event("scroll"));
      },
    });
  });
  // With the picture button too, the part from the name down to Send is taller than what the keyboard leaves at large text.
  const bo = { pictures: false };
  await page.route("**/api/bo", async (route) => {
    const { action } = route.request().postDataJSON() as { action: string };
    const body = action === "status" ? { status: "ok", available: true, pictures: bo.pictures, maxChars: 2000 } : { status: "ok", reply: "A short reply, for the length of a line or two on a phone.", showHelp: false, openCard: false, conversationFull: false };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  const see = (offsetTop: number, height: number) => page.evaluate(([top, h]) => (window as unknown as { see: (top: number, height: number) => void }).see(top, h), [offsetTop, height]);
  // On top at its middle, and whole between these two lines of the window.
  const clearIn = (id: string, from: number, to: number) =>
    page.getByTestId(id).evaluate((el, [a, b]) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= a - 1 && r.bottom <= b + 1 && el.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
    }, [from, to]);
  await signedUpUnconfirmed(email, password, { locale });
  await confirmEmail(email);
  await page.goto(`${route}/sign-in`);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("main form button[type=submit]").first().click();
  await expect(page).toHaveURL(RegExp(`${route}/app$`), { timeout: 20_000 });
  await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
  await page.setViewportSize({ width: 320, height: 640 });
  // A finger, or a mouse held a moment: both take focus from the box as a click() in a test doesn't.
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const press = async (id: string, how: "touch" | "mouse") => {
    const r = (await page.getByTestId(id).boundingBox())!;
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (how === "touch") {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      return;
    }
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
  };
  // Bo's page at this text size, with a few messages to scroll.
  const open = async (percent: number) => {
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * percent) / 100, fixed: (13 * percent) / 100 } });
    await page.goto(`${route}/app/bo`);
    await expect(page.getByTestId("bo-consent-accept").or(page.getByTestId("bo-text"))).toBeVisible();
    if (await page.getByTestId("bo-consent-accept").isVisible()) await page.getByTestId("bo-consent-accept").click();
    await expect(page.getByTestId("bo-text")).toBeVisible();
    for (let n = 0; n < 4; n++) {
      await page.getByTestId("bo-text").fill(`Message ${n}`);
      await page.getByTestId("bo-send").click();
      await expect(page.getByTestId("bo-text")).toHaveValue("");
    }
  };
  // The box focused, the keyboard up, and the window's lower 300 px visible, at the end of the page.
  const typing = async () => {
    await page.getByTestId("bo-text").focus();
    await see(340, 300);
    await expect(page.getByTestId("bo-typing-row")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  };
  // The keyboard still up, scrolled to the start of the page: the bar is there instead of the row.
  const readingBack = async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await see(0, 300);
    await expect.poll(() => clearIn("bo-away-row", 0, 300), { message: "the bar" }).toBe(true);
  };
  return { bo, see, clearIn, press, open, typing, readingBack };
}

// "Bo, Moodbow's AI" and help stay on screen while a phone's keyboard is up, reading back too (UX, 15 Dec: it's the only
// line that says Bo is an AI). A real phone is still looked at by hand.
test("Bo's screen with a phone's keyboard up: the name and help stay in what's visible", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(240_000);
  const email = newEmail();
  const password = newPassword();
  try {
    const { bo, see, clearIn, open, typing, readingBack } = await phoneWithKeyboard(page, email, password);
    for (const percent of [100, 200, 300]) {
      await open(percent);
      // Typing: the visible part is the window's lower 300 px, where the box is. The usual row is there, and no bar.
      await typing();
      for (const id of ["bo-typing-row", "bo-text", "bo-send"]) await expect.poll(() => clearIn(id, 340, 640), { message: `${id} while typing, ${percent}%` }).toBe(true);
      await expect(page.getByTestId("bo-away-row")).toHaveCount(0);
      // Reading back, the box still with focus: the bar is at the top of what's visible, with the name whole and help in it.
      await readingBack();
      await expect(page.getByTestId("bo-away-row")).toContainText("Bo, Moodbow's AI");
      expect(await clearIn("bo-get-help-away", 0, 300), `help in the bar, ${percent}%`).toBe(true);
      const bar = await page.getByTestId("bo-away-row").evaluate((el) => ({ tall: el.getBoundingClientRect().height, spills: el.scrollWidth > el.clientWidth }));
      expect(bar.tall, `most of the conversation still shows, ${percent}%`).toBeLessThanOrEqual(120);
      expect(bar.spills).toBe(false);
      console.log(`Bo's bar with the keyboard up at ${percent}%: ${bar.tall} px`);
      await see(0, 640);

      // The same with the picture button: at the end of the page nothing lies over Send, and the name and help are whole,
      // in the usual row or, when that has gone off the top, in the bar.
      bo.pictures = true;
      await page.goto("/app/bo");
      await expect(page.getByTestId("bo-picture-add")).toBeVisible();
      await typing();
      // To the end each time: the room the bar needs is only there once the bar is.
      const sendAtTheEnd = async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        return clearIn("bo-send", 340, 640);
      };
      await expect.poll(sendAtTheEnd, { message: `Send at the end, with pictures, ${percent}%` }).toBe(true);
      const inRow = await clearIn("bo-typing-row", 340, 640);
      if (!inRow) await expect.poll(() => clearIn("bo-away-row", 340, 640), { message: `the bar at the end, with pictures, ${percent}%` }).toBe(true);
      await expect.poll(sendAtTheEnd, { message: `Send, with the name there too, ${percent}%` }).toBe(true);
      expect(await clearIn(inRow ? "bo-get-help-typing" : "bo-get-help-away", 340, 640), `help at the end, with pictures, ${percent}%`).toBe(true);
      console.log(`With pictures at ${percent}%: the name is in ${inRow ? "the usual row" : "the bar"}`);
      await see(0, 640);
      bo.pictures = false;
    }
  } finally {
    await cleanup(email);
  }
});

// German's name and help take two lines each on the smallest phone, the tallest of the nine languages (the Web Tester,
// 15 Dec): the box must still be whole, on arriving with the picture button and at the end of the page while typing.
test("Bo's screen in German on the smallest phone: the box is whole on arriving, and while typing", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(240_000);
  const email = newEmail();
  try {
    const { bo, see, clearIn, open, typing } = await phoneWithKeyboard(page, email, newPassword(), "de");
    const tops = () => page.evaluate(() => Object.fromEntries(["bo-typing-row", "bo-text", "bo-send", "bo-end-row", "bo-away-row"].map((id) => {
      const r = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
      return [id, r ? [Math.round(r.top), Math.round(r.bottom)] : null];
    })));
    for (const percent of [100, 200, 300]) {
      await open(percent);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await typing();
      // To the end each time: the room the bar needs is only there once the bar is.
      const atTheEnd = async (id: string) => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        return clearIn(id, 340, 640);
      };
      for (const id of ["bo-text", "bo-send"]) await expect.poll(() => atTheEnd(id), { message: `${id} while typing, ${percent}%` }).toBe(true);
      const help = (await page.getByTestId("bo-away-row").count()) ? "bo-get-help-away" : "bo-get-help-typing";
      await expect.poll(() => atTheEnd(help), { message: `help while typing, ${percent}%` }).toBe(true);
      console.log(`German, typing at ${percent}%: ${JSON.stringify(await tops())}`);
      await see(0, 640);

      bo.pictures = true;
      await page.goto("/de/app/bo");
      await expect(page.getByTestId("bo-picture-add")).toBeVisible();
      // Nobody has touched the page: this is where arriving puts it.
      const arrived = (await page.getByTestId("bo-header").getAttribute("data-pinned")) === null ? "bo-get-help-end" : "bo-get-help";
      for (const id of ["bo-text", "bo-send", arrived]) await expect.poll(() => clearIn(id, 0, 640), { message: `${id} on arriving, ${percent}%` }).toBe(true);
      console.log(`German, arriving at ${percent}%: ${JSON.stringify(await tops())}`);
      bo.pictures = false;
    }
  } finally {
    await cleanup(email);
  }
});

// One press each, with the keyboard up, on what's there only while typing (the Web Tester and the Reviewer, 15 Dec). The
// press takes focus from the box and the keyboard goes; the help card must open on it and stay, and Send must send.
for (const [id, where] of [["bo-get-help-typing", "the row above the box"], ["bo-get-help-away", "the bar"]] as const) {
  test(`Bo's screen with a phone's keyboard up: one press on help in ${where} opens the card, and it stays`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
    test.setTimeout(180_000);
    const email = newEmail();
    try {
      const { see, clearIn, press, open, typing, readingBack } = await phoneWithKeyboard(page, email, newPassword());
      for (const percent of [100, 200, 300]) {
        await open(percent);
        const said = await page.getByTestId("bo-message-person").count();
        for (const how of ["touch", "mouse"] as const) {
          const what = `${how}, ${percent}%`;
          const back = async () => {
            await typing();
            if (id === "bo-get-help-away") await readingBack();
            await expect.poll(() => clearIn(id, 0, 640), { message: `help is there, ${what}` }).toBe(true);
          };
          await back();
          await expect(page.getByTestId("bo-text")).toBeFocused();
          await press(id, how);
          await expect(page.getByTestId("safety-card"), what).toBeVisible();
          await see(0, 640);
          await page.waitForTimeout(1000);
          await expect(page.getByTestId("safety-card"), `${what}: a second later, the keyboard gone`).toBeVisible();
          // Closed: focus is in the box again, the conversation is as it was, and the help is there as before.
          await page.getByTestId("safety-close").click();
          await expect(page.getByTestId("safety-card"), what).toHaveCount(0);
          await expect(page.getByTestId("bo-text"), `${what}: closed`).toBeFocused();
          await expect(page.getByTestId("bo-message-person")).toHaveCount(said);
          await back();
          await see(0, 640);
        }
      }
    } finally {
      await cleanup(email);
    }
  });
}

test("Bo's screen with a phone's keyboard up: one press on Send sends", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(180_000);
  const email = newEmail();
  try {
    const { see, press, open, typing } = await phoneWithKeyboard(page, email, newPassword());
    for (const percent of [100, 200, 300]) {
      await open(percent);
      for (const how of ["touch", "mouse"] as const) {
        const said = await page.getByTestId("bo-message-person").count();
        await typing();
        await page.getByTestId("bo-text").fill(`Sent by ${how}`);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await press("bo-send", how);
        await expect(page.getByTestId("bo-message-person"), `${how}, ${percent}%`).toHaveCount(said + 1);
        await expect(page.getByTestId("bo-text")).toHaveValue("");
        await see(0, 640);
      }
    }
  } finally {
    await cleanup(email);
  }
});

test("Bo's screen with a phone's keyboard up: one press on the picture button asks first", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Page.setFontSizes is Chromium's");
  test.setTimeout(180_000);
  const email = newEmail();
  try {
    const { bo, see, clearIn, press, open, typing } = await phoneWithKeyboard(page, email, newPassword());
    bo.pictures = true;
    for (const percent of [100, 200, 300]) {
      await open(percent);
      for (const how of ["touch", "mouse"] as const) {
        await typing();
        // In the middle of what's visible, as someone about to press it has it.
        const inView = async () => {
          await page.getByTestId("bo-picture-add").evaluate((el) => {
            const r = el.getBoundingClientRect();
            window.scrollBy(0, (r.top + r.bottom) / 2 - 490);
          });
          return clearIn("bo-picture-add", 340, 640);
        };
        await expect.poll(inView, { message: `the button is there, ${how}, ${percent}%` }).toBe(true);
        await expect(page.getByTestId("bo-text")).toBeFocused();
        await press("bo-picture-add", how);
        await expect(page.getByTestId("bo-picture-consent"), `${how}, ${percent}%`).toBeVisible();
        await see(0, 640);
        await page.waitForTimeout(1000);
        await expect(page.getByTestId("bo-picture-consent"), `${how}, ${percent}%: a second later, the keyboard gone`).toBeVisible();
        await page.getByTestId("bo-picture-consent-decline").click();
        await expect(page.getByTestId("bo-picture-consent")).toHaveCount(0);
      }
    }
  } finally {
    await cleanup(email);
  }
});

// No page waits on Bo (UX, Reviewer): with the function hanging, Today's check-in and Me's help
// are on the page, and the button never comes. A real account; /api/bo held, never answered.
test("Bo's status never holds a page: check-in and help first, with the function hanging", async ({ page }) => {
  const email = newEmail();
  try {
    await accountAtSetup(page, email);
    await expect(page.getByTestId("checkin-card")).toBeVisible({ timeout: 15_000 });
    await page.route("**/api/bo", () => {});
    for (const [path, id] of [["/app", "checkin-card"], ["/app/me", "me-get-help"]]) {
      const started = Date.now();
      await page.goto(path);
      await expect(page.getByTestId(id), path).toBeVisible();
      expect(Date.now() - started, `${path}: on the page without waiting on Bo`).toBeLessThan(10_000);
      await expect(page.getByTestId("bo-button"), path).toHaveCount(0);
    }
  } finally {
    await cleanup(email);
  }
});
