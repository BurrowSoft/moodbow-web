// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_LOCALES } from "@/i18n/routing";
import { findArticle, helpArticles, renderArticle } from "./helpContent";
import { isPendingMet } from "./legalContent";

// The 1.2 features' Help articles (UX & PM, 12 Nov): each shows once the web has the feature
// (its own flag) or the app build people have does (a help-only app-* id, the decision 212
// pattern), and says only what that side does. Nothing is published while both are off.
type Row = {
  slug: string;
  app: string; // the help-only app id, as in the article (underscores)
  web: string | null; // the web flag, or null for an app-only feature
  shows: string; // en text that's there on either side
  appOnly?: string[]; // en text only the app's build brings
  webOnly?: string[]; // en text only the web brings
};

const ROWS: Row[] = [
  // The app keeps Edit, Delete and the moves in a menu per row (UX 12 Nov).
  { slug: "things-that-help", app: "app_toolbox", web: "toolbox_live", shows: "If you feel dizzy, stop and breathe normally.", appOnly: ["the menu beside each item"] },
  // The emergency line is inside the block too, so the article is never live on its own.
  {
    slug: "safety-plan",
    app: "app_safety_plan",
    web: "safety_plan_live",
    shows: "Making my surroundings safer",
    appOnly: ["Show my safety plan without unlocking", "opens without a connection"],
  },
  // The web prints; the app shares a PDF.
  {
    slug: "appointment",
    app: "app_appointment",
    web: "appointment_live",
    shows: "Nothing here is saved or sent",
    appOnly: ["<strong>Share as PDF</strong>"],
    webOnly: ["<strong>Print</strong>"],
  },
  // The help line (UX): help when a letter is written and when it's opened.
  {
    slug: "letters",
    app: "app_letters",
    web: "letters_live",
    shows: "Moodbow shows help when you write it and when you open it.",
    appOnly: ["you also get a notification that day"],
  },
];

// Every language with its own Help folder, served or not yet.
const LOCALES = [...ALL_LOCALES];
// Everything else as it really is; these two ids as the case says.
const withIds = (row: Row, app: boolean, web: boolean) => (id: string) => (id === row.app ? app : id === row.web ? web : isPendingMet(id));
const render = (locale: string, row: Row, app: boolean, web: boolean) => renderArticle(findArticle(locale, row.slug)!, withIds(row, app, web));

describe.each(ROWS)("Help: $slug (1.2)", (row) => {
  it("every language has it", () => {
    for (const locale of LOCALES) expect(findArticle(locale, row.slug), locale).not.toBeNull();
  });

  it("nothing at all while every condition is off: a 404, in every language", () => {
    for (const locale of LOCALES) expect(renderArticle(findArticle(locale, row.slug)!, () => false), locale).toBe("");
  });

  // An article can carry other features' paragraphs under their own ids (things-that-help has
  // grounding and Three good things, met with 1.3.0), so with only this feature off the page may
  // still be there, but never with this feature's text.
  it("none of the feature's text while neither side has it", () => {
    const html = render("en", row, false, false);
    for (const text of [row.shows, ...(row.appOnly ?? []), ...(row.webOnly ?? [])]) expect(html, text).not.toContain(text);
  });

  it("shows with the app's build alone, with the app's lines", () => {
    for (const locale of LOCALES) expect(render(locale, row, true, false), locale).not.toBe("");
    const html = render("en", row, true, false);
    expect(html).toContain(row.shows);
    for (const text of row.appOnly ?? []) expect(html, text).toContain(text);
    for (const text of row.webOnly ?? []) expect(html, text).not.toContain(text);
  });

  it.runIf(row.web !== null)("shows with the web's flag alone, without the app's lines", () => {
    for (const locale of LOCALES) expect(render(locale, row, false, true), locale).not.toBe("");
    const html = render("en", row, false, true);
    expect(html).toContain(row.shows);
    for (const text of row.appOnly ?? []) expect(html, text).not.toContain(text);
    for (const text of row.webOnly ?? []) expect(html, text).toContain(text);
  });

  it("as published now: a 404 exactly while both are off", () => {
    const on = isPendingMet(row.app) || (row.web !== null && isPendingMet(row.web));
    for (const locale of LOCALES) expect(renderArticle(findArticle(locale, row.slug)!) === "", locale).toBe(!on);
  });
});

// UX 12 Nov (as the app and the web's Today): due letters oldest written first; Not now keeps any
// letter card off Today for the rest of that day on this device.
describe("Help: letters' day rules", () => {
  it("say the order and the day's hide", () => {
    const on = (id: string) => id === "letters_live" || id === "app_letters" || isPendingMet(id);
    const en = renderArticle(findArticle("en", "letters")!, on);
    expect(en).toContain("the one you wrote first comes first");
    expect(en).toContain("Today shows no letter card again that day on this device");
  });
});

// The rule for the whole journal (UX, 29 Dec): it's the same on every day, and the help button stands in Me and on the
// safety plan. So no other article says it's on a page.
describe("Help: where the help button is", () => {
  it("only these articles name it, in every language, with everything met", () => {
    for (const locale of LOCALES) {
      const label = JSON.parse(readFileSync(`src/messages/${locale}.json`, "utf8")).me.meGetHelpNow as string;
      const named = helpArticles(locale)
        .filter((a) => renderArticle(a, () => true).replaceAll("&#39;", "'").replaceAll("&quot;", '"').includes(label))
        .map((a) => a.slug)
        .sort();
      expect(named, locale).toEqual(["ai-reflections", "bo", "get-help-now", "safety-plan"]);
    }
  });
});
