// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import de from "./de.json";
import fr from "./fr.json";

// French typography (1.4.3, UX 27 Nov): before ? ! : ; a no-break space (U+00A0, the one every fr string already
// uses), never an ordinary one. An ordinary space lets the line break before the mark, and a lone «?» on its own
// line reads as a typo. The app's ARB has the same guard. Only an ORDINARY space fails: "{label}: {value}"
// (export.exportField, pinned by the shared contract export-text.md, as in the app) has none and stays, and so
// does a time (7:30). Anything inside a URL is skipped.
const MARKS = "?!:;";

// Each ordinary space before a mark in `text`, as a short snippet; `skip` marks positions that aren't prose.
function ordinarySpacesBeforeMarks(text: string, skip: boolean[] = []): string[] {
  const out: string[] = [];
  const urls = [...text.matchAll(/https?:\/\/\S+/g)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
  for (let i = 1; i < text.length; i++) {
    if (!MARKS.includes(text[i]) || text[i - 1] !== " " || skip[i] || skip[i - 1]) continue;
    if (urls.some(([a, b]) => i >= a && i < b)) continue;
    out.push(JSON.stringify(text.slice(Math.max(0, i - 30), i + 1)));
  }
  return out;
}

// What isn't prose in a help page: fenced and inline code, link targets, the front matter's own "key:", the
// {pending:…} markers, and table-alignment rows.
function helpSkips(text: string): boolean[] {
  const skip = new Array<boolean>(text.length).fill(false);
  const mask = (re: RegExp) => {
    for (const m of text.matchAll(re)) for (let i = m.index ?? 0; i < (m.index ?? 0) + m[0].length; i++) skip[i] = true;
  };
  mask(/```[\s\S]*?```/g);
  mask(/`[^`\n]*`/g);
  mask(/\]\([^)]*\)/g);
  mask(/^[A-Za-z_][\w-]*:/gm);
  mask(/\{\/?pending(:[^}]*)?\}/g);
  mask(/^\|?\s*:?-{3,}.*$/gm);
  return skip;
}

function leaves(obj: unknown, prefix = ""): [string, string][] {
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v, key) : typeof v === "string" ? [[key, v] as [string, string]] : [];
  });
}

describe("fr typography: a no-break space before ? ! : ;", () => {
  it("the check itself: flags an ordinary space, not U+00A0, a time or a URL", () => {
    expect(ordinarySpacesBeforeMarks("Vraiment ?")).toHaveLength(1);
    expect(ordinarySpacesBeforeMarks("Note ; puis : fin !")).toHaveLength(3);
    expect(ordinarySpacesBeforeMarks("Vraiment ? Oui !")).toEqual([]);
    expect(ordinarySpacesBeforeMarks("à 7:30, voir https://moodbow.com/fr/help?x=1 :)")).toHaveLength(1);
    expect(ordinarySpacesBeforeMarks("{label}: {value}")).toEqual([]);
    expect(ordinarySpacesBeforeMarks("Quoi ?? Non !!")).toHaveLength(2);
  });

  it("every fr message", () => {
    const bad = leaves(fr).flatMap(([key, value]) => ordinarySpacesBeforeMarks(value).map((s) => `${key}: ${s}`));
    expect(bad).toEqual([]);
  });

  it("every fr help page's prose", () => {
    const dir = join(process.cwd(), "content", "help", "fr");
    const pages = readdirSync(dir).filter((f) => f.endsWith(".md"));
    expect(pages.length).toBeGreaterThanOrEqual(40);
    const bad = pages.flatMap((f) => {
      const text = readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n");
      return ordinarySpacesBeforeMarks(text, helpSkips(text)).map((s) => `${f}: ${s}`);
    });
    expect(bad).toEqual([]);
  });
});

// German (1.4.3, UX 27 Nov, as the app's ARB, per Duden): every «…» has U+00A0 right before it, so it never starts
// a line at 200 % text and never sticks to the word («Deine Karte wird vorbereitet …»). The help pages quote those
// labels, so they follow too.
// One exception: a quoted label that starts with the pet's name, shown as «…» («**… ausblenden**»). There the dots
// stand for a word, with nothing before them in the label. Only right after an opening ** and before a word, with or
// without the name's own «s» («**…s Zimmer**»).
const deNameFirst = /(^|[\s(])\*\*…(?=s?[ \u00a0]\p{L})/gmu;
const deEllipsisWithoutNbsp = (text: string) => /(^|[^ ])…/.test(text.replace(deNameFirst, "$1**"));

describe("de typography: U+00A0 right before every «…»", () => {
  it("the check itself", () => {
    expect(deEllipsisWithoutNbsp("Wird geladen …")).toBe(true);
    expect(deEllipsisWithoutNbsp("Wird geladen…")).toBe(true);
    expect(deEllipsisWithoutNbsp("Wird geladen …")).toBe(false);
    expect(deEllipsisWithoutNbsp("Import läuft … {done} von {total}")).toBe(false);
    // The pet's name first in a quoted label
    expect(deEllipsisWithoutNbsp("Tippe auf **… ausblenden**.")).toBe(false);
    expect(deEllipsisWithoutNbsp("Wähle **…s Zimmer**.")).toBe(false);
    expect(deEllipsisWithoutNbsp("Wähle **…s**.")).toBe(true);
    expect(deEllipsisWithoutNbsp("Wähle …s Zimmer.")).toBe(true);
    expect(deEllipsisWithoutNbsp("**… oben behalten** und **Wird geladen …**")).toBe(true);
    expect(deEllipsisWithoutNbsp("**Wird geladen**… bitte warten")).toBe(true);
    expect(deEllipsisWithoutNbsp("Tippe auf **…**")).toBe(true);
    expect(deEllipsisWithoutNbsp("Tippe auf … ausblenden")).toBe(true);
  });

  it("every de message", () => {
    expect(leaves(de).filter(([, value]) => deEllipsisWithoutNbsp(value)).map(([key]) => key)).toEqual([]);
  });

  it("every de help page", () => {
    const dir = join(process.cwd(), "content", "help", "de");
    const pages = readdirSync(dir).filter((f) => f.endsWith(".md"));
    expect(pages.length).toBeGreaterThanOrEqual(40);
    expect(pages.filter((f) => deEllipsisWithoutNbsp(readFileSync(join(dir, f), "utf8")))).toEqual([]);
  });
});

// German long compounds (#391, the Web Tester's 320 px / 200 % pass, UX): the browser's own hyphenation split them
// badly («Nutzungsbedin-/gungen», «zusammeng / ehört» with no hyphen, a lone «.»), so a soft hyphen (U+00AD) marks
// the seam. Invisible unless the line breaks there. Keep it when the copy changes.
describe("de soft hyphens at the compound seams", () => {
  const SHY = "­";
  const at = (ns: string, key: string) => (de as unknown as Record<string, Record<string, string>>)[ns]![key]!;
  it.each([
    ["common", "terms", `Nutzungs${SHY}bedingungen`],
    ["common", "consumerHealthData", `Gesundheits${SHY}daten`],
    ["home", "featureInsightsTitle", `zusammen${SHY}gehört`],
    ["home", "heroSub", `zusammen${SHY}gehört.`],
    // Me's links and the shortcuts dialog's «?» row: whole, they pushed Me 86 px sideways at 320 px / 200 % (#391).
    ["me", "mePrivacy", `Datenschutz${SHY}erklärung`],
    ["me", "meTerms", `Nutzungs${SHY}bedingungen`],
    ["me", "shortcutsTitle", `Tasten${SHY}kürzel`],
  ])("%s.%s has «%s»", (ns, key, word) => {
    expect(at(ns, key)).toContain(word);
  });
  it("only at the seam: one soft hyphen in each", () => {
    for (const [ns, key] of [["common", "terms"], ["common", "consumerHealthData"], ["home", "featureInsightsTitle"], ["home", "heroSub"], ["me", "mePrivacy"], ["me", "meTerms"], ["me", "shortcutsTitle"]]) {
      expect(at(ns!, key!).split(SHY).length - 1, `${ns}.${key}`).toBe(1);
    }
  });
});
