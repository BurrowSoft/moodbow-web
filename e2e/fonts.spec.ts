import { expect, test, type Page } from "@playwright/test";

// Vietnamese (UX, 7 Dec): Poppins has none of the stacked letters (ệ, ữ, ấ…), so a vi page is set in Prompt
// alone, never a system font mid-word; every other page stays Poppins. What the browser actually drew with, asked
// of Chromium (CSS.getPlatformFontsForNode) for every text node on the page, one by one: asked of an element, it
// answers for the element's whole subtree, so a child's glyphs would count against its parent.
const VI_ONLY = /[ăâđêôơưĂÂĐÊÔƠƯẠ-ỹ]/;
// The one exception (UX, 7 Dec, kept strict): an arrow (U+2190–21FF, "Tôi → …" on the help pages), which neither
// face has, may come from another face, and only as many glyphs as the node has arrows. Any letter, digit or other
// mark drawn by another face fails.
const ARROWS = /[←-⇿]/g;
// Chromium names a face by its file: "Prompt Medium" is Prompt's 500. Its family is the first word.
const family = (face: string) => face.split(" ")[0];
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
// Text nodes only: CSS-generated content (::before, ::after, ::marker) isn't a DOM text node and isn't checked here.

type Node_ = { nodeId: number; nodeType: number; nodeName: string; nodeValue: string; children?: Node_[] };

async function offFace(page: Page, want: string) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = (await cdp.send("DOM.getDocument", { depth: -1 })) as { root: Node_ };
  const texts: Node_[] = [];
  const walk = (n: Node_, inBody: boolean) => {
    if (SKIP.has(n.nodeName)) return;
    if (n.nodeType === 3 && inBody && n.nodeValue.trim()) texts.push(n);
    for (const c of n.children ?? []) walk(c, inBody || n.nodeName === "BODY");
  };
  walk(root, false);
  const off: string[] = [];
  let drawn = 0, vietnamese = 0;
  for (const t of texts) {
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId: t.nodeId });
    if (!fonts.length) continue; // not rendered (hidden)
    drawn++;
    if (VI_ONLY.test(t.nodeValue)) vietnamese++;
    const others = fonts.filter((f) => family(f.familyName) !== want);
    const glyphs = others.reduce((n, f) => n + f.glyphCount, 0);
    if (glyphs > (t.nodeValue.match(ARROWS) ?? []).length) off.push(`"${t.nodeValue.trim().slice(0, 40)}": ${others.map((f) => `${f.familyName} ${f.glyphCount}`).join(", ")}`);
  }
  await cdp.detach();
  return { off, drawn, vietnamese };
}

test("Vietnamese pages are drawn in Prompt alone; English pages in Poppins alone", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium" || testInfo.project.name !== "desktop", "CSS.getPlatformFontsForNode is Chromium's; once is enough");
  for (const path of ["/vi", "/vi/welcome", "/vi/sign-in", "/vi/help/get-help-now"]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const { off, vietnamese } = await offFace(page, "Prompt");
    expect(vietnamese, `${path}: text with Vietnamese letters`).toBeGreaterThan(0);
    expect(off, path).toEqual([]);
  }
  // The vi pages above set the locale cookie, and with it "/" would show Vietnamese: the English pages start fresh.
  await page.context().clearCookies();
  for (const path of ["/", "/welcome", "/sign-in"]) {
    await page.goto(path);
    await expect(page.locator("html"), path).toHaveAttribute("lang", "en");
    await page.evaluate(() => document.fonts.ready);
    const { off, drawn } = await offFace(page, "Poppins");
    expect(drawn, path).toBeGreaterThan(0);
    expect(off, path).toEqual([]);
  }
});
