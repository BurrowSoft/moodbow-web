import { expect, test, type Page } from "@playwright/test";

// Vietnamese (UX, 7 Dec): Poppins has none of the stacked letters (ệ, ữ, ấ…), so a vi page is set in Prompt
// alone, never a system font mid-word; every other page stays Poppins. What the browser actually drew with,
// asked of Chromium (CSS.getPlatformFontsForNode), for every element whose own text is on the page.
const VI_ONLY = /[ăâđêôơưĂÂĐÊÔƠƯẠ-ỹ]/;
// Chromium names a face by its file: "Prompt Medium" is Prompt's 500. Its family is the first word.
const family = (face: string) => face.split(" ")[0];
const PLAIN = /^[\p{L}\p{M}\p{N}\s.,:;!?'"’‘“”()\-–—&/%+@…]*$/u;

async function facesOf(page: Page, onlyVietnamese: boolean) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "body h1, body h2, body p, body a, body button, body label, body li" });
  const faces = new Set<string>();
  let checked = 0;
  for (const nodeId of nodeIds) {
    const { node } = await cdp.send("DOM.describeNode", { nodeId, depth: 1 });
    const own = (node.children ?? []).filter((c) => c.nodeType === 3).map((c) => c.nodeValue).join("");
    // Letters, digits and everyday punctuation only: a symbol or emoji may rightly come from another face.
    if (!own.trim() || !PLAIN.test(own) || (onlyVietnamese && !VI_ONLY.test(own))) continue;
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    for (const f of fonts) faces.add(f.familyName);
    checked++;
  }
  await cdp.detach();
  return { faces: [...faces].sort(), checked };
}

test("Vietnamese pages are drawn in Prompt alone; English pages in Poppins alone", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium" || testInfo.project.name !== "desktop", "CSS.getPlatformFontsForNode is Chromium's; once is enough");
  for (const path of ["/vi", "/vi/welcome", "/vi/sign-in", "/vi/help/get-help-now"]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const { faces, checked } = await facesOf(page, true);
    expect(checked, `${path}: elements with Vietnamese letters`).toBeGreaterThan(0);
    expect([...new Set(faces.map(family))], path).toEqual(["Prompt"]);
  }
  for (const path of ["/", "/welcome", "/sign-in"]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const { faces, checked } = await facesOf(page, false);
    expect(checked, path).toBeGreaterThan(0);
    expect([...new Set(faces.map(family))], path).toEqual(["Poppins"]);
  }
});
