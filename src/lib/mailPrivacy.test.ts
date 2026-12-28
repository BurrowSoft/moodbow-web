import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scrubEvent as countEvent } from "./analytics";
import { scrubBreadcrumb, scrubEvent } from "./sentryScrub";

// The two pages an e-mail's own link opens keep its token in their address, after the "#". Nothing the site sends may
// carry it (UX): no visit or tap, no error report, no picture or font from somewhere else.
const TOKEN = `t0k3n_${"A-9".repeat(12)}Z`;
const PAGES = ["/gift", "/de/gift", "/news", "/pt-br/news"].map((path) => `https://www.moodbow.com${path}#${TOKEN}`);

describe("the token of an e-mail's link stays in the browser", () => {
  it("has a real token's form", () => expect(TOKEN).toMatch(/^[A-Za-z0-9_-]{43}$/));

  it.each(PAGES)("%s: no visit and no tap is counted", (url) => {
    expect(countEvent({ type: "pageview", url })).toBeNull();
    expect(countEvent({ type: "event", url, payload: { name: "language_switch", data: { locale: "de" } } })).toBeNull();
    expect(countEvent({ type: "event", url, payload: { name: "cta_store_play" } })).toBeNull();
  });

  it.each(PAGES)("%s: an error report has the page, never the token", (url) => {
    const report = scrubEvent({
      message: url,
      transaction: url,
      request: { url, method: "GET", headers: { Referer: url } },
      tags: { url, transaction: url, note: url },
      extra: { url },
      contexts: { nextjs: { request_path: url }, trace: { trace_id: "t", data: { url } } },
      exception: { values: [{ type: "TypeError", value: url, mechanism: { data: { url } }, stacktrace: { frames: [{ filename: url, abs_path: url, function: "f", vars: { url } }] } }] },
      breadcrumbs: [
        { category: "navigation", data: { from: url, to: url } },
        { category: "fetch", message: url, data: { url, method: "POST", status_code: 200, body: url } },
        { category: "console", message: url },
        { category: "ui.click", message: url },
      ],
    });
    expect(JSON.stringify(report)).not.toContain(TOKEN);
    expect(JSON.stringify(scrubBreadcrumb({ category: "navigation", data: { from: url, to: url } }))).not.toContain(TOKEN);
    const where = url.split("#")[0];
    expect(report.request?.url).toBe(where);
    expect(report.exception.values[0].stacktrace.frames[0]).toEqual({ filename: where, abs_path: where, function: "f" });
  });

  it("a script file's own name stays, so an error can still be found", () => {
    const file = "app:///_next/static/chunks/app/[locale]/gift/page-1a2b.js";
    const report = scrubEvent({ exception: { values: [{ type: "TypeError", stacktrace: { frames: [{ filename: file }, { filename: `${file}?dpl=x` }] } }] } });
    expect(report.exception.values[0].stacktrace.frames).toEqual([{ filename: file }, { filename: file }]);
  });

  it("the pages load nothing from another site, and only one call has the token", () => {
    const files = ["app/[locale]/gift/page.tsx", "app/[locale]/gift/GiftView.tsx", "app/[locale]/gift/GiftBox.tsx", "app/[locale]/news/page.tsx", "app/[locale]/news/NewsOffView.tsx", "components/MailPage.tsx", "components/mailCard.ts", "lib/mailToken.ts"];
    for (const file of files) {
      const source = readFileSync(`src/${file}`, "utf8");
      expect(source, file).not.toMatch(/https?:\/\/|url\(|fetch\(|sendBeacon|localStorage|sessionStorage|document\.cookie|console\./);
    }
    expect(readFileSync("src/lib/newsCalls.ts", "utf8").match(/fetch\(/g)).toHaveLength(1);
  });

  it("their headers: no referrer, not kept, not for search engines", () => {
    const config = readFileSync("next.config.ts", "utf8");
    const start = config.indexOf('...["/s", "/:locale/s"');
    const entry = config.slice(start, config.indexOf("})),", start));
    // After the site's own entry, whose Referrer-Policy it replaces.
    expect(start).toBeGreaterThan(config.indexOf('source: "/(.*)"'));
    for (const path of ["/gift", "/:locale/gift", "/news", "/:locale/news"]) expect(entry).toContain(`"${path}"`);
    for (const [key, value] of [
      ["Cache-Control", "no-store"],
      ["Referrer-Policy", "no-referrer"],
      ["X-Robots-Tag", "noindex, nofollow"],
    ]) {
      expect(entry).toContain(`{ key: "${key}", value: "${value}" }`);
    }
  });
});
