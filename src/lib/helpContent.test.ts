// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_LOCALES, routing } from "@/i18n/routing";
import { findArticle, helpArticles, helpIndex, helpPageMet, parseArticle, renderArticle, TOPICS } from "./helpContent";
import { applyPending, isPendingMet, pendingIds } from "./legalContent";
import { isHiddenPage } from "./sitemapPages";

const all = () => helpArticles("en");

describe("help articles (content/help, copied verbatim from specs/help)", () => {
  it("each has a title, a summary and a known topic", () => {
    expect(all().length).toBeGreaterThanOrEqual(14);
    for (const a of all()) {
      expect(a.title, a.slug).not.toBe("");
      expect(a.summary, a.slug).not.toBe("");
      expect(TOPICS, a.slug).toContain(a.topic);
    }
  });

  it("every pending marker is well-formed (underscores) and a real condition", () => {
    for (const a of all()) {
      expect(a.source, a.slug).not.toMatch(/\{pending:[^}]*-[^}]*\}/);
      for (const id of pendingIds(a.source)) expect(() => isPendingMet(id), `${a.slug}: ${id}`).not.toThrow();
      // Every opening has its closing.
      expect((a.source.match(/\{pending:/g) ?? []).length, a.slug).toBe((a.source.match(/\{\/pending\}/g) ?? []).length);
    }
  });

  it("no article links to a page that's hidden on Production", () => {
    for (const a of all()) {
      for (const [, href] of renderArticle(a, () => true).matchAll(/href="([^"]+)"/g)) {
        if (href.startsWith("/")) expect(isHiddenPage(href, { vercelEnv: "production" }), `${a.slug} → ${href}`).toBe(false);
      }
    }
  });

  it("an article that's all pending isn't published; one with live text is", () => {
    const none = () => false;
    const slugs = helpIndex("en", none).flatMap((g) => g.articles.map((a) => a.slug));
    expect(slugs).not.toContain("ai-reflections");
    expect(slugs).not.toContain("share-card");
    expect(slugs).toContain("check-ins");
    expect(helpIndex("en", () => true).flatMap((g) => g.articles.map((a) => a.slug))).toContain("ai-reflections");
  });

  it("a removed whole-line bullet leaves no empty bullet (getting-started with AI off)", () => {
    const html = renderArticle(findArticle("en", "getting-started")!, () => false);
    expect(html).not.toMatch(/<li>\s*<\/li>/);
    expect(html).not.toContain("{pending");
  });

  it("the index keeps the topic order and every locale has its articles", () => {
    const topics = helpIndex("en", () => true).map((g) => g.topic);
    expect(topics).toEqual(TOPICS.filter((t) => topics.includes(t)));
    for (const locale of [...routing.locales, ...ALL_LOCALES]) expect(helpArticles(locale).length).toBeGreaterThan(0);
  });

  it.each(["th", "fr", "es", "pt-br", "de", "it", "vi", "id"])("%s has every English article: the same slugs, topics and pending blocks, each parsing", (locale) => {
    const en = helpArticles("en");
    const articles = helpArticles(locale);
    expect(articles.map((a) => a.slug)).toEqual(en.map((a) => a.slug));
    for (const a of articles) {
      const e = en.find((x) => x.slug === a.slug)!;
      expect(a.topic, a.slug).toBe(e.topic);
      expect(pendingIds(a.source), a.slug).toEqual(pendingIds(e.source));
      expect(a.title, a.slug).not.toBe(e.title);
    }
    // Every article a build of this language publishes renders (the build prerenders them all).
    for (const a of articles) expect(() => renderArticle(a, () => true)).not.toThrow();
  });

  it("parsing refuses a malformed article; unknown slugs aren't found", () => {
    expect(() => parseArticle("x", "no front matter")).toThrow();
    expect(() => parseArticle("x", "---\ntitle: T\nsummary: S\ntopic: Nope\n---\nbody")).toThrow();
    expect(findArticle("en", "../privacy")).toBeNull();
    expect(findArticle("en", "nope")).toBeNull();
  });
});

describe("Help is public, scoped to what's live (decision 212)", () => {
  it("live on Production (the app's Me → Help & FAQ opens it) and on Previews", () => {
    for (const path of ["/help", "/help/check-ins", "/help/delete-account"]) {
      expect(isHiddenPage(path, { vercelEnv: "production" }), path).toBe(false);
      expect(isHiddenPage(path, { vercelEnv: "preview" }), path).toBe(false);
    }
  });

  // What the 0.9 app build has (the Mobile Dev's list): shown; the rest, and
  // the web journal's lines, hidden until their own conditions.
  const published = (slug: string) => renderArticle(findArticle("en", slug)!);

  it("articles about features that are off have nothing left: a 404", () => {
    // The AI go-live (UX, 23 Nov) publishes these: each is out exactly when its condition is met.
    expect(published("ai-reflections") === "", "ai-reflections").toBe(!isPendingMet("ai_live"));
    expect(published("your-week") === "", "your-week").toBe(!isPendingMet("weekly_report_live"));
    // Bo's article is published for everyone (UX, 14 Dec: Bo is in the app); only the web chat's sentences wait.
    expect(published("bo"), "bo").not.toBe("");
    // The shortcuts go live with the web launch step (UX 2026-11-04): a
    // 404 before it, published after.
    expect(published("keyboard-shortcuts") === "").toBe(!isPendingMet("shortcuts_live"));
    // The 0.9.7 app build's (UX): the widget, import and Patterns, a 404
    // until the app build people have has them (or the web, for import and
    // Patterns).
    const either = (...ids: string[]) => ids.some((id) => isPendingMet(id));
    expect(published("widget") === "", "widget").toBe(!either("widget_live"));
    expect(published("import") === "", "import").toBe(!either("app_import", "import_live"));
    expect(published("patterns") === "", "patterns").toBe(!either("app_patterns", "patterns_live"));
  });

  it("the app's app lock shows (decision 188), and its widget line only with the widget", () => {
    expect(published("app-lock")).toContain("Forgot your PIN?");
    expect(published("app-lock").includes("widget")).toBe(isPendingMet("widget_live"));
  });

  it("the app's on this day, daily reminder, offline start and month share card show", () => {
    expect(published("on-this-day")).toContain("Hide for today");
    expect(published("offline")).toContain("opens without a connection");
    expect(published("reminders")).toContain("Daily reminder");
    expect(published("share-card")).toContain("Moodbow rainbow");
    expect(published("timeline")).toContain("Share this month");
    // In 0.9.7 (7) (no 0.9.6 was ever uploaded; UX): the chart, milestone and year cards and the
    // writing prompt show too, in en and th.
    const th = (slug: string) => renderArticle(findArticle("th", slug)!);
    for (const label of ["Chart", "Milestone", "Year"]) expect(published("share-card")).toContain(`<strong>${label}</strong>`);
    for (const label of ["กราฟ", "หมุดหมาย", "ปี"]) expect(th("share-card")).toContain(`<strong>${label}</strong>`);
    expect(published("entries")).toContain("<strong>Another</strong>");
    expect(th("entries")).toContain("<strong>ข้อความอื่น</strong>");
  });

  it("the app's start without an email (0.9.4, decision 216): getting started and backing up show", () => {
    expect(published("getting-started")).toContain("Skip for now");
    expect(published("getting-started")).not.toContain("Create your account");
    expect(published("backing-up")).toContain("Back up your journal");
    expect(findArticle("en", "backing-up")!.topic).toBe("Privacy & account");
  });

  // The app releases' features (UX 2026-11-03): each article or line shows
  // once its help-only app id is met (the app build people have), in en and
  // th, with the app's way (✕ or Back) and no web-only steps until the web
  // journal is live.
  describe("the 0.9.7 features: shown by the app build people have", () => {
    // Both ways named, so these hold whether or not the id is met in
    // content/conditions.json yet (the publish-day flips just flip it).
    const withMet = (on: string[], off: string[] = []) => (id: string) => on.includes(id) || (!off.includes(id) && isPendingMet(id));
    const render = (locale: string, slug: string, on: string[], off: string[] = []) => renderArticle(findArticle(locale, slug)!, withMet(on, off));
    for (const [id, slug, text] of [
      ["app_calendar", "calendar", "Calendar"],
      ["app_search", "search", "(or use Back)"],
      ["app_export_csv", "privacy-and-data", "Spreadsheet (.csv)"],
      ["app_writing_prompts", "entries", "Another"],
      ["app_share_cards_more", "share-card", "Milestone"],
      ["app_year_card", "share-card", "twelve bands"],
    ] as const) {
      it(`${id}: ${slug} says "${text}" only once it's met`, () => {
        expect(render("en", slug, [], [id]), id).not.toContain(text);
        expect(render("en", slug, [id]), id).toContain(text);
        // th has the same block (parity), so it appears with the same id.
        expect(render("th", slug, [], [id]), id).not.toBe(render("th", slug, [id]));
      });
    }

    it("search and the CSV line: no web-only steps or web import while those are off", () => {
      const search = render("en", "search", ["app_search"], ["web_journal_live"]);
      expect(search).not.toContain("Esc");
      expect(render("en", "search", ["app_search", "web_journal_live"])).toContain("press Esc on the web");
      const csv = render("en", "privacy-and-data", ["app_export_csv"], ["import_live"]);
      expect(csv).toContain("Excel or Google Sheets.");
      expect(csv).not.toContain("import");
      expect(render("en", "privacy-and-data", ["app_export_csv", "import_live"])).toContain("which Moodbow can import again on the web.");
    });
  });

  // In 0.9.7 (7) (0.9.5 was frozen, never uploaded; UX): calendar, search and the CSV line show, in en
  // and th, as the app has them; the web-only step and web import only with those switches.
  it("the app's 0.9.7: the calendar and search articles and the CSV line are published, en and th", () => {
    const th = (slug: string) => renderArticle(findArticle("th", slug)!);
    const slugs = helpIndex("en").flatMap((g) => g.articles.map((a) => a.slug));
    expect(slugs).toEqual(expect.arrayContaining(["calendar", "search"]));
    expect(published("calendar")).toContain("<strong>Calendar</strong>");
    expect(th("calendar")).toContain("<strong>ปฏิทิน</strong>");
    expect(published("search")).toContain("(or use Back)");
    expect(published("search").includes("Esc")).toBe(isPendingMet("web_journal_live"));
    expect(th("search")).toContain("(หรือใช้ปุ่มย้อนกลับ)");
    expect(th("search").includes("Esc")).toBe(isPendingMet("web_journal_live"));
    expect(published("privacy-and-data")).toContain("<strong>Spreadsheet (.csv)</strong>");
    expect(published("privacy-and-data").includes("import")).toBe(isPendingMet("import_live"));
    expect(th("privacy-and-data")).toContain("<strong>สเปรดชีต (.csv)</strong>");
  });

  // Shown by whichever comes first, the app build people have (app-*) or
  // the web's own switch ({pending:a|b}, UX 2026-11-04): Patterns (0.9.7 /
  // patterns-live) and import (0.9.7 / import-live).
  describe("Patterns and import: the app's or the web's", () => {
    const only = (on: string[], off: string[]) => (id: string) => on.includes(id) || (!off.includes(id) && isPendingMet(id));
    for (const [slug, app, web, text] of [
      ["patterns", "app_patterns", "patterns_live", "Patterns in your check-ins"],
      ["import", "app_import", "import_live", "Import from another app"],
    ] as const) {
      it(`${slug}: a 404 with neither, the same article with either`, () => {
        for (const locale of ["en", "th"]) {
          const render = (on: string[], off: string[]) => renderArticle(findArticle(locale, slug)!, only(on, off));
          expect(render([], [app, web]), `${locale} neither`).toBe("");
          expect(render([app], [web]), `${locale} app`).not.toBe("");
          expect(render([web], [app]), `${locale} web`).toBe(render([app], [web]));
        }
        expect(renderArticle(findArticle("en", slug)!, only([app], [web]))).toContain(text);
      });
    }
  });

  it("backing up's steps are a numbered list (styled in globals.css; Web Tester's regression pass)", () => {
    for (const locale of ["en", "th"]) {
      const html = renderArticle(findArticle(locale, "backing-up")!);
      expect(html, locale).toMatch(/<ol>\s*<li>/);
      expect(html.match(/<li>/g), locale).toHaveLength(4);
    }
  });

  // The app's back-up card is in Me (app 1.3, 14 Nov), not on Today: step 1 names Me, never Today
  // (UX & PM, 21 Dec), in every language, with that language's own tab names.
  it("backing up's step 1 points to the card in Me, not Today", () => {
    for (const locale of ALL_LOCALES) {
      const { app } = JSON.parse(readFileSync(`src/messages/${locale}.json`, "utf8")) as { app: { tabToday: string; tabMe: string } };
      const step1 = renderArticle(findArticle(locale, "backing-up")!).replace(/&#39;/g, "'").match(/<li>([\s\S]*?)<\/li>/)![1];
      expect(step1, locale).toContain(`<strong>${app.tabMe}</strong>`);
      expect(step1, locale).not.toContain(app.tabToday);
    }
  });

  // The web journal's lines follow web-journal-live (the web launch step
  // shows them), the AI line ai-live: these hold before and after each flip.
  it("the web journal's lines show only with the web journal, the AI line only with AI", () => {
    const web = isPendingMet("web_journal_live");
    expect(published("getting-started").includes("moodbow.com")).toBe(web);
    expect(published("getting-started").includes("on the web")).toBe(web);
    expect(published("backing-up").includes("moodbow.com")).toBe(web);
    expect(published("offline").includes("browser")).toBe(web);
    expect(published("sign-in").includes("on the web")).toBe(web);
    expect(published("reminders").includes("on the web")).toBe(web);
    expect(published("delete-account").includes("AI")).toBe(isPendingMet("ai_live"));
  });
});

// A journal with no email can't be opened again after signing out: Forgot PIN's advice
// must not reach those people without the warning (UX).
// Help → Bo (UX, 14 Dec): Bo is in the app, and app users had no Bo page, so the article is published for everyone.
// Only the web chat's sentences wait for bo-live (Bo's own web gate); until then one line says Bo isn't on the web yet.
// (Fragments without apostrophes: marked writes ' as &#39;.)
describe("Help → Bo", () => {
  const article = () => findArticle("en", "bo")!;
  const WEB_TAP = "On the web, tap";
  const NOT_YET = "Bo is in the Moodbow app.";
  const WEB_REPORT = "On the web, the button is always under the reply.";
  // The app's middle button is the pet and opens Bo's room (UX); shown only once app_bo_two is met.
  const ROOM = "tap the middle button in the bottom bar";
  it("published on Production: what Bo is, its privacy and limits, and that it isn't on the web yet", () => {
    const production = (id: string) => helpPageMet(id, { vercelEnv: "production" });
    const text = renderArticle(article(), production);
    for (const part of ["Bo is Moodbow", "Anthropic", "Want to talk to someone?", "5 messages a day", NOT_YET]) expect(text, part).toContain(part);
    expect(text).not.toContain(WEB_TAP);
    // Follows the flag, so it holds before and after the 2.0 flip (Reviewer).
    expect(text.includes(ROOM), "the room line follows app_bo_two").toBe(production("app_bo_two"));
  });
  it("2.0 on, Bo not on the web: the app lines, still no web chat", () => {
    const text = renderArticle(article(), (id) => id !== "bo_live");
    expect(text).toContain(ROOM);
    expect(text).toContain(NOT_YET);
    expect(text).not.toContain(WEB_TAP);
    // App 2.0.1 (UX, 15 Dec): no "Talk to Bo" button on Today; a reply is held to report it, and 2.0's button is named as the older way.
    expect(text).not.toContain("Talk to");
    expect(text).toContain("hold the reply");
    expect(text).toContain("In older versions of the app, the button is right under the reply.");
    // The room's menu and hearts (2.0.1).
    for (const line of ["Show feelings", "Keep … at the top", "Hide …", "Change pet", "Double-tap a message"]) expect(text, line).toContain(line);
    expect(text).not.toContain(WEB_REPORT);
  });
  it("2.0 off: the app's old buttons, as before", () => {
    const text = renderArticle(article(), (id) => id !== "bo_live" && id !== "app_bo_two");
    expect(text).toContain("Talk to Bo");
    expect(text).toContain("Report this reply");
    expect(text).not.toContain("hold the reply");
    for (const line of ["Show feelings", "Double-tap a message"]) expect(text, line).not.toContain(line);
  });
  it("with Bo on the web: its sentences show and the not-yet line goes", () => {
    const text = renderArticle(article(), () => true);
    expect(text).toContain(WEB_TAP);
    // The chat has no help button of its own: the card comes beside the message it's about.
    expect(text).not.toContain("always on Bo");
    expect(text).toContain(WEB_REPORT);
    expect(text).not.toContain(NOT_YET);
    for (const old of ["its own tab", "the pet in the middle"]) expect(text, old).not.toContain(old);
  });
  it("a Preview drafts the web chat's sentences, as the page did (helpPageMet)", () => {
    expect(renderArticle(article(), (id) => helpPageMet(id, { vercelEnv: "preview" }))).toContain(WEB_TAP);
  });
  it("is in the Help index", () => {
    expect(helpIndex("en").flatMap((g) => g.articles.map((a) => a.slug))).toContain("bo");
  });
});

describe("Help → App lock: no email, no signing out", () => {
  it.each([
    ["en", "don't sign out"],
    ["fr", "ne vous déconnectez pas"],
    ["es", "no cierres sesión"],
    ["pt-br", "não saia da conta"],
    ["de", "melde dich nicht ab"],
    ["it", "non uscire"],
    ["th", "อย่าออกจากระบบ"],
  ])("%s", (language, warning) => {
    expect(readFileSync(`content/help/${language}/app-lock.md`, "utf8")).toContain(warning);
    // Face ID or a fingerprint still opens it, so that comes before "we can't get you back in".
    expect(readFileSync(`content/help/${language}/app-lock.md`, "utf8")).toContain("Face ID");
  });
});

// 1.3.0 ships with Plus off (decision 255): no help text may name Plus while plus is unmet, even with
// every free feature on. The Plus features' own conditions stay off with it.
// Plus off = neither the web's nor the app's (app_plus, legal/app-plus): a Plus line shows with either.
// ai_plans_live: the AI plans are Basic and Plus (specs/ai-plans.md), so they flip only with Plus on sale; their
// Help names Plus and goes with it.
const PLUS_ONLY = new Set(["plus", "app_plus", "offer_live", "letters_live", "app_letters", "pictures_live", "app_pictures", "lifts_live", "app_icons", "ai_plans_live"]);
describe("Help with Plus off: no article names Plus", () => {
  it.each(ALL_LOCALES)("%s", (language) => {
    for (const a of helpArticles(language)) {
      const text = renderArticle(a, (id) => !PLUS_ONLY.has(id));
      if (text.trim() === "") continue; // an article with nothing left is a 404
      // French "Plus de…" / "Plus d'…" means "more", and "Plus tard" is the app's Later button: not the product.
      expect(text, `${language}/${a.slug}`).not.toMatch(/\bPlus\b(?! de\b| d['’]| tard\b)/);
    }
  });
});

// Moodbow 2.0 with Plus off (UX, 14 Dec): its Plus lines sit behind {pending:plus|app_plus} inside app_bo_two, so 2.0
// itself never makes a page name Plus. Your pet is all about choosing with Plus: without Plus it's a 404, and no page
// names it (bo.md's "see Your pet" is behind the same gate).
describe("2.0 on, Plus off: no Plus, and no Your pet", () => {
  // Everything else on, app_bo_two and bo_live included.
  const plusOff = (id: string) => !PLUS_ONLY.has(id);
  it.each(ALL_LOCALES)("%s", (language) => {
    const pet = findArticle(language, "your-pet")!;
    expect(renderArticle(pet, () => true), `${language}: Your pet with everything on`).not.toBe("");
    expect(renderArticle(pet, plusOff), `${language}: Your pet with Plus off`).toBe("");
    for (const a of helpArticles(language)) {
      const text = renderArticle(a, plusOff);
      expect(text, `${language}/${a.slug} names Your pet`).not.toContain(`<strong>${pet.title}</strong>`);
      expect(text, `${language}/${a.slug} names Plus`).not.toMatch(/\bPlus\b(?! de\b| d['’]| tard\b)/);
    }
    // The Limits line keeps its free allowance with Plus off.
    expect(renderArticle(findArticle(language, "bo")!, plusOff), `${language}: Limits`).toMatch(/\b5\b/);
  });
});

// UX, 26 Nov: Moodbow Plus's Free list names the safety plan only once the web has it (safety-plan-live), in every
// language; the rest of the list stays as it is.
describe("Moodbow Plus's Free list and the safety plan", () => {
  const PLAN: Record<string, string> = { en: "safety plan", fr: "plan de sécurité", es: "plan de seguridad", "pt-br": "plano de segurança", de: "Sicherheitsplan", it: "piano di sicurezza", th: "แผนความปลอดภัย", vi: "kế hoạch an toàn", id: "rencana keselamatan" };
  it.each(ALL_LOCALES)("%s", (language) => {
    const article = findArticle(language, "moodbow-plus");
    expect(article, language).not.toBeNull();
    const off = renderArticle(article!, (id) => id !== "safety_plan_live");
    const on = renderArticle(article!, () => true);
    expect(off, language).not.toContain(PLAN[language]);
    expect(on, language).toContain(PLAN[language]);
    // Only the plan goes: the same list, one item shorter.
    expect(off.replace(/\s+/g, " ").length, language).toBeLessThan(on.replace(/\s+/g, " ").length);
  });
});

// The app's 2.3 (UX, 25 Dec): your pet's Room, the tone, pictures sent to Bo, and pictures in entries and in letters. Each
// text waits for its own condition, whatever else is live.
describe("Help for 2.3: each text only with its own condition", () => {
  const NEW = ["bo_tone_live", "app_bo_pictures", "app_pet_room", "app_pet_feelings", "entry_pictures_live", "letter_pictures_live", "app_my_year"] as const;
  type New = (typeof NEW)[number];
  const text = (html: string) => html.replace(/<[^>]+>/g, "").split("&#39;").join("'").split("&quot;").join('"').split("&amp;").join("&");
  // Everything on but `id`, which is as the case says, and what came later: what paws get besides pets has its own tests below.
  const LATER = ["app_paw_extras", "paw_shop_live"];
  const rest = (id: New, on: boolean) => (one: string) => (one === id ? on : !LATER.includes(one));

  // What each condition brings, in English: once with it, never without it.
  const BRINGS: [string, New, string][] = [
    ["bo", "app_pet_room", "The house button next to it opens your pet's Room: its things, colors and moods and, with Plus, its feelings. See Your pet."],
    ["bo", "app_pet_room", "With Plus, Tone is there too: how your pet talks to you."],
    ["bo", "bo_tone_live", "Choose it under Tone in the menu at the top right of the chat in newer versions of the app, or in Me."],
    ["bo", "bo_tone_live", "Without Plus, Bo is always warm. The tone never changes the help you see."],
    ["bo", "bo_tone_live", "not your name or email. With Plus, the tone you chose goes with them. Anthropic normally deletes them within 30 days"],
    ["bo", "app_bo_pictures", "In the app, a picture you send goes to Bo for that reply only. It isn't kept on our servers. Your phone keeps its own copy until you clear the chat."],
    ["letters", "letter_pictures_live", "Pictures: you can add up to 3 pictures while you write. They're added when you save, and they stay hidden with your letter until it opens. Once a letter is saved, you can't add more."],
    ["letters", "letter_pictures_live", "The letter and its pictures are gone for good."],
    ["letters", "letter_pictures_live", "Moodbow's AI never reads them or sees their pictures. They're included with their pictures when you export your data, locked ones too."],
    ["moodbow-plus", "letter_pictures_live", "letters to future me, pictures in your entries and letters, up to 10 goals"],
    ["moodbow-plus", "bo_tone_live", "With Plus, Bo also talks in the tone you chose in Me: warm, direct or brief."],
    ["moodbow-plus", "app_pet_room", "In the app, Plus also adds six new feelings for your pet. See Your pet."],
    ["moodbow-plus", "app_pet_room", "Your paws and everything you got with them stay yours."],
    ["moodbow-plus", "app_pet_room", "Colors and things you got for your other pets are kept too, and come back when you have that pet again."],
    ["your-pet", "app_pet_room", "On Today, tap the house button next to your pet. In the chat, it's at the top right, and …'s Room is in the menu next to it. In Choose your pet, tap a pet of yours, then the house button on its picture. With Plus, that works for every pet."],
    ["your-pet", "app_pet_room", "The small pictures in Choose your pet always show pets in their usual colors."],
    ["your-pet", "app_pet_room", "All of this works with AI off too."],
    ["your-pet", "app_pet_room", "Without Plus, each thing costs 2 paws."],
    ["your-pet", "app_pet_room", "With Moodbow Plus, you have every pet at once, and you don't see paws or prices."],
    ["your-pet", "app_pet_room", "Tap a thing or a color to try it on, as many as you like. Then tap the button that names the price to get all of them at once. Only that button uses paws."],
    ["your-pet", "app_pet_room", "With Plus you don't need paws: every pet is there for you, with all its things and colors. Just tap Wear."],
    ["your-pet", "app_pet_room", "Things and colors you only had with Plus come off your pets, and go back on if Plus comes back."],
    ["moodbow-plus", "app_pet_room", "Things and colors you only had with Plus come off your pets, and go back on if Plus comes back."],
    ["moodbow-plus", "app_pet_room", "every pet at once, with all their things and colors, and app icons"],
    ["your-pet", "app_pet_room", "The first is free. Without Plus, the other two cost 7 paws each."],
    ["your-pet", "app_pet_room", "Feelings: with Plus, there are six: Loved, Proud, Curious, Surprised, Sleepy and Here for you. Tap one and your pet shows it."],
    ["your-pet", "app_pet_feelings", "It can also show them by itself when it replies to you."],
    ["your-pet", "app_pet_room", "It's only to try: your own check-ins don't change."],
    ["your-pet", "app_pet_room", "The lamp: tap it to turn off the lights. The app changes to dark mode, and your pet falls asleep."],
    ["your-pet", "app_pet_room", "stay yours. So do their colors and things. If your pet isn't one of them"],
    ["your-pet", "app_pet_feelings", "Without Plus, your pet goes back to its usual feelings and its usual warm way of talking."],
    ["pictures", "entry_pictures_live", "You can add up to 3 pictures to any entry, while you write it or later. Tap Add a picture under the text."],
    ["pictures", "entry_pictures_live", "A draft keeps your words, not your pictures."],
    ["pictures", "entry_pictures_live", "Moodbow's AI never sees the pictures in your journal"],
    ["pictures", "entry_pictures_live", "Deleting: tap × on a picture, then Delete."],
    ["pictures", "letter_pictures_live", "You can also add up to 3 pictures to a letter to future you while you write it. They stay hidden with the letter until it opens. See Letters to future me."],
    ["pictures", "letter_pictures_live", "Limits: up to 3 pictures in an entry or a letter, and one monthly amount for both."],
    ["pictures", "app_bo_pictures", "Pictures you send to Bo in the chat are the only ones it sees, for that reply only."],
    ["goals", "app_my_year", "My 2027 is a night sky for your year, in newer versions of the app."],
    ["offline", "app_my_year", "tags you add, small steps for your goals and routine items you tick while offline"],
    ["moodbow-plus", "app_my_year", "the appointment summary, up to 3 goals for the year at a time in the app, export"],
    ["moodbow-plus", "app_my_year", "letters, up to 10 goals for the year at a time in the app, more themes"],
  ];
  // What each condition retires: there without it, gone with it.
  const RETIRES: [string, New, string][] = [
    ["your-pet", "app_pet_feelings", "Without Plus, your pet goes back to its usual warm way of talking."],
    ["letters", "letter_pictures_live", "The letter is gone for good."],
    ["letters", "letter_pictures_live", "Moodbow's AI never reads them. They're included when you export your data, locked ones too."],
    ["moodbow-plus", "app_pet_room", "Your paws and the pets you got with them stay yours."],
    ["moodbow-plus", "app_pet_room", "every pet at once and app icons"],
    ["your-pet", "app_pet_room", "With Moodbow Plus, you have every pet at once."],
    ["pictures", "entry_pictures_live", "When you star an entry as a moment (★), you can add up to 3 pictures to it."],
    ["pictures", "entry_pictures_live", "Moodbow's AI never sees your pictures"],
    ["pictures", "entry_pictures_live", "If you remove the star, Moodbow asks whether to keep the pictures or delete them."],
  ];
  it.each(BRINGS)("%s, %s: %s", (slug, id, line) => {
    const article = findArticle("en", slug)!;
    expect(text(renderArticle(article, rest(id, true))).split(line)).toHaveLength(2);
    expect(text(renderArticle(article, rest(id, false)))).not.toContain(line);
  });
  it.each(RETIRES)("%s, %s retires: %s", (slug, id, line) => {
    const article = findArticle("en", slug)!;
    expect(text(renderArticle(article, rest(id, false))).split(line)).toHaveLength(2);
    expect(text(renderArticle(article, rest(id, true)))).not.toContain(line);
  });

  // The other languages have the same blocks (above); each condition also has to change the same pages as in English and
  // leave the same number of paragraphs and points, so no line is lost or doubled in a language nobody here reads.
  const shape = (html: string) => ["<p>", "<li>", "<ul>", "<ol>"].map((tag) => html.split(tag).length - 1);
  it.each(ALL_LOCALES)("%s: the same pages change, by as many paragraphs and points as in English", (language) => {
    let changed = 0;
    for (const english of helpArticles("en")) {
      const article = findArticle(language, english.slug)!;
      for (const id of NEW.filter((one) => pendingIds(english.source).includes(one))) {
        const [on, off] = [renderArticle(article, rest(id, true)), renderArticle(article, rest(id, false))];
        expect(on, `${language}/${article.slug}: ${id}`).not.toBe(off);
        expect([shape(on), shape(off)], `${language}/${article.slug}: ${id}`).toEqual([shape(renderArticle(english, rest(id, true))), shape(renderArticle(english, rest(id, false)))]);
        changed++;
      }
    }
    // bo 3, goals 1, letters 1, moodbow-plus 5, offline 1, pictures 3, your-pet 2.
    expect(changed).toBe(16);
  });

  // "The chat" and the pet's Room are two places: no page calls the chat a room any more.
  it("no English page calls the chat Bo's room or your pet's room", () => {
    for (const a of helpArticles("en")) expect(a.source, a.slug).not.toMatch(/'s room\b/);
  });
});

// The picture page's own name and summary follow what can have pictures (a title and a summary may hold {pending:…} too).
describe("a title and a summary with {pending:…} blocks", () => {
  it("are read with the same conditions as the body; one left empty is refused, and an unknown condition too", () => {
    const raw = "---\ntitle: {pending:!x}Old{/pending}{pending:x}New{/pending}\nsummary: S{pending:x} and more{/pending}\ntopic: Help\n---\nbody";
    expect(parseArticle("x", raw, () => false)).toMatchObject({ title: "Old", summary: "S" });
    expect(parseArticle("x", raw, () => true)).toMatchObject({ title: "New", summary: "S and more" });
    expect(() => parseArticle("x", raw.replace("{pending:!x}Old{/pending}", ""), () => false)).toThrow("needs a title and a summary");
    expect(() => parseArticle("x", raw)).toThrow("Unknown pending condition");
  });

  const head = (language: string, ...on: string[]) => {
    const { title, summary } = findArticle(language, "pictures", (id) => (id === "entry_pictures_live" || id === "letter_pictures_live" ? on.includes(id) : isPendingMet(id)))!;
    return { title, summary };
  };
  it("the picture page in English: moments, then entries, then entries and letters", () => {
    expect(head("en")).toEqual({ title: "Pictures in your moments", summary: "Add up to 3 pictures to a moment." });
    expect(head("en", "entry_pictures_live")).toEqual({ title: "Pictures in your journal", summary: "Add up to 3 pictures to an entry." });
    expect(head("en", "entry_pictures_live", "letter_pictures_live")).toEqual({ title: "Pictures in your journal", summary: "Add up to 3 pictures to an entry or a letter." });
    // The Help index names it the same way.
    const named = (met: (id: string) => boolean) => helpIndex("en", met).flatMap((g) => g.articles).find((a) => a.slug === "pictures")?.title;
    expect(named(() => true)).toBe("Pictures in your journal");
    expect(named((id) => id !== "entry_pictures_live")).toBe("Pictures in your moments");
  });
  it.each(ALL_LOCALES)("%s: the same steps, and no block left in the words", (language) => {
    const moments = head(language), entries = head(language, "entry_pictures_live"), letters = head(language, "entry_pictures_live", "letter_pictures_live");
    expect(entries.title).not.toBe(moments.title);
    expect(letters.title).toBe(entries.title);
    expect(new Set([moments.summary, entries.summary, letters.summary]).size).toBe(3);
    for (const { title, summary } of [moments, entries, letters]) expect(title + summary).not.toMatch(/[{}]/);
    // The same blocks as in English, in the same order.
    const ids = (l: string) => pendingIds(readFileSync(`content/help/${l}/pictures.md`, "utf8").split(/^---\s*$/m)[1]);
    expect(ids(language)).toEqual(ids("en"));
    expect(ids(language)).toContain("letter_pictures_live");
  });
});

// What paws can get in the app beyond a pet, and paws from the store: none of its words are in a page's source before its condition.
describe("app_paw_extras and paw_shop_live: not met, their words are nowhere in Help", () => {
  const IDS = ["app_paw_extras", "paw_shop_live"];
  const off = (id: string) => !IDS.includes(id) && isPendingMet(id);
  const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\*\*/g, "").replace(/^(?:- |#+ |\d+\. )/gm, "").replace(/\s+/g, " ").trim();
  const PAGES = ["your-pet", "moodbow-plus", "themes", "bo"];

  it.each(ALL_LOCALES)("%s", (language) => {
    for (const slug of PAGES) {
      const article = findArticle(language, slug, off)!;
      const words = applyPending(article.source, off).hidden.filter((b) => IDS.includes(b.id)).map((b) => plain(b.text)).filter((w) => w.length > 11);
      expect(words.length, `${language}/${slug}: blocks`).toBeGreaterThan(0);
      const page = plain(renderArticle(article, off)), with_ = plain(renderArticle(article, (id) => IDS.includes(id) || isPendingMet(id)));
      // Counted, not shown: a failure names the page and the block's number.
      expect(words.flatMap((w, i) => (page.includes(w) ? [i] : [])), `${language}/${slug}: in the page before its condition`).toEqual([]);
      expect(words.some((w) => with_.includes(w)), `${language}/${slug}: in the page once it's met`).toBe(true);
    }
    // No other article waits on them, and no title or summary does (the Help index and the sitemap are made of these).
    const waiting = helpArticles(language, off).filter((a) => pendingIds(a.source).some((id) => IDS.includes(id))).map((a) => a.slug);
    expect(waiting.sort()).toEqual([...PAGES].sort());
    const named = (met: (id: string) => boolean) => JSON.stringify(helpIndex(language, met).map((g) => g.articles.map((a) => [a.slug, a.title, a.summary])));
    expect(named(off) === named((id) => IDS.includes(id) || isPendingMet(id)), `${language}: the index is the same`).toBe(true);
  });

  it.each([
    [false, false, "goes back to its usual warm way of talking."],
    [false, true, "goes back to its usual warm way of talking, unless you got tones with paws."],
    [true, false, "goes back to its usual feelings and its usual warm way of talking."],
    [true, true, "goes back to its usual feelings and its usual warm way of talking. Feelings and tones you got with paws stay."],
  ])("Your pet after Plus, with app_pet_feelings %s and app_paw_extras %s", (feelings, extras, end) => {
    const met = (id: string) => (id === "app_pet_feelings" ? feelings : id === "app_paw_extras" ? extras : isPendingMet(id));
    const article = findArticle("en", "your-pet", met)!;
    const last = plain(renderArticle(article, met).match(/<p>(?:(?!<\/p>)[\s\S])*Without Plus, your pet goes back(?:(?!<\/p>)[\s\S])*<\/p>/)![0]);
    expect(last.slice(last.indexOf("Without Plus, your pet ") + "Without Plus, your pet ".length)).toBe(end);
  });
});
