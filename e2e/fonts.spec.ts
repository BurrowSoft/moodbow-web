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
// The Thai block (U+0E00–0E7F): the only letters a lang="th" node may draw in Prompt on another language's page.
const THAI = /[฀-๿]/g;
// Chromium names a face by its file: "Prompt Medium" is Prompt's 500. Its family is the first word.
const family = (face: string) => face.split(" ")[0];
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
// Text nodes only: CSS-generated content (::before, ::after, ::marker) isn't a DOM text node and isn't checked here.

type Node_ = { nodeId: number; nodeType: number; nodeName: string; nodeValue: string; attributes?: string[]; children?: Node_[] };
// The lang an element sets for itself (attributes come as [name, value, name, value…]), or the one it inherits.
const langOf = (n: Node_, inherited: string) => {
  const a = n.attributes ?? [];
  for (let i = 0; i < a.length; i += 2) if (a[i] === "lang") return a[i + 1].toLowerCase();
  return inherited;
};

// want: the page's face. Text inside an element marked lang="vi" on another language's page (the switcher's
// "Tiếng Việt", the Web Tester, V9) is Prompt, like a vi page (globals.css).
async function offFace(page: Page, want: string) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = (await cdp.send("DOM.getDocument", { depth: -1 })) as { root: Node_ };
  const texts: { node: Node_; lang: string }[] = [];
  const walk = (n: Node_, inBody: boolean, lang: string) => {
    if (SKIP.has(n.nodeName)) return;
    if (n.nodeType === 3 && inBody && n.nodeValue.trim()) texts.push({ node: n, lang });
    const own = n.nodeType === 1 && n.nodeName !== "HTML" ? langOf(n, lang) : lang;
    for (const c of n.children ?? []) walk(c, inBody || n.nodeName === "BODY", own);
  };
  walk(root, false, "");
  const off: string[] = [];
  const thaiInPrompt = new Set<string>();
  let drawn = 0, vietnamese = 0, viItems = 0;
  for (const { node: t, lang } of texts) {
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId: t.nodeId });
    if (!fonts.length) continue; // not rendered (hidden)
    drawn++;
    if (VI_ONLY.test(t.nodeValue)) vietnamese++;
    const face = lang === "vi" ? "Prompt" : want;
    if (lang === "vi" && want !== "Prompt") viItems++;
    // Thai inside another language's page (the switcher's "ไทย"): Poppins has no Thai, so --font-sans draws its
    // letters in Prompt (fonts.ts), as "Tiếng Việt" is Prompt on every page. Only Thai letters may: any Latin
    // in a lang="th" node stays Poppins. Each such node is listed, so the test pins which ones they are.
    const thai = lang === "th" && want !== "Prompt" ? fonts.filter((f) => family(f.familyName) === "Prompt") : [];
    if (thai.length) thaiInPrompt.add(t.nodeValue.trim());
    const thaiGlyphs = thai.length ? (t.nodeValue.match(THAI) ?? []).length : 0;
    if (thai.reduce((n, f) => n + f.glyphCount, 0) > thaiGlyphs) off.push(`"${t.nodeValue.trim().slice(0, 40)}": Prompt beyond its Thai letters`);
    const others = fonts.filter((f) => family(f.familyName) !== face && !thai.includes(f));
    const glyphs = others.reduce((n, f) => n + f.glyphCount, 0);
    if (glyphs > (t.nodeValue.match(ARROWS) ?? []).length) off.push(`"${t.nodeValue.trim().slice(0, 40)}": ${others.map((f) => `${f.familyName} ${f.glyphCount}`).join(", ")}`);
  }
  await cdp.detach();
  return { off, drawn, vietnamese, viItems, thaiInPrompt: [...thaiInPrompt].sort() };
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
    const { off, drawn, thaiInPrompt } = await offFace(page, "Poppins");
    expect(drawn, path).toBeGreaterThan(0);
    expect(off, path).toEqual([]);
    // Thai is offered (#477): the switcher's endonym is the only text an English page draws in Prompt.
    expect(thaiInPrompt, path).toEqual(["ไทย"]);
  }
});
